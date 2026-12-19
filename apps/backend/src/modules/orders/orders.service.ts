import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import {
  canTransitionKot,
  KOT_STARTED_STATUSES,
  type BillPreviewDto,
  type BillSplitDto,
  type CartItemDto,
  type CheckoutDto,
  type CreateOrderDto,
  type RefundDto,
  type SessionUser,
  type UpdateOrderDto,
  type UpdateOrderItemDto,
} from '@estiasipos-restaurant/types';
import { AuditService } from '../../audit/audit.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { GiftCardsService } from '../gift-cards/gift-cards.service';
import { InventoryService } from '../inventory/inventory.service';
import { MarketingService } from '../marketing/marketing.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { resolveProfile } from './escpos/encoder';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import {
  computeOrderTotals,
  priceLine,
  round2,
  toEffectiveInclusiveUnitPrice,
} from './pricing';
import {
  computeBill,
  assertEnteredAmountMatches,
  assertManualDiscountAllowed,
  discountPercentOf,
  isSplitBillSettled,
  manualDiscountEntry,
  settlePayments,
  splitBillShares,
  type Bill,
} from './settlement';
import type { TaxMode } from '@estiasipos-restaurant/types';
import {
  adjustOnlinePrice,
  type OnlinePriceAdjust,
} from '../../common/online-price';
import { ReferralsService } from '../referrals/referrals.service';
import { VerifactuService } from '../verifactu/verifactu.service';
import { MyDataService } from '../mydata/mydata.service';
import { MonthlyLockService } from '../accounting/monthly-lock.service';
import { localDate } from '../../common/time';
import { fromMinor } from '../../payment-gateways/money';

const KOT_FORWARD_STATUSES = [
  'ACCEPTED',
  'PREPARING',
  'READY',
  'SERVED',
] as const;

// Interactive transactions default to a 5 s timeout. A checkout does real work
// inside one transaction — stock deduction, fiscal records, audit, a couple of
// advisory-locked reads — and on a large bill that legitimately exceeds 5 s,
// which would otherwise roll back a payment the guest already handed over. The
// per-order lock is a try-lock (see checkout()), so waiters no longer queue on
// a connection; this timeout covers the winner's own work, not a queue.
const CHECKOUT_TX_OPTS = { timeout: 30_000, maxWait: 10_000 } as const;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    /** Refuses refunds booked into a already-closed month. */
    private readonly monthlyLock: MonthlyLockService,
    private readonly giftCards: GiftCardsService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly marketing: MarketingService,
    private readonly webhooks: WebhooksService,
    private readonly verifactu: VerifactuService,
    private readonly mydata: MyDataService,
    private readonly referrals: ReferralsService,
  ) {}

  async listOpen(branchId: string, tableId?: string) {
    return this.prisma.order.findMany({
      where: { branchId, status: 'OPEN', ...(tableId ? { tableId } : {}) },
      include: { table: true, items: true, customer: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getOrder(branchId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, branchId },
      include: {
        table: true,
        customer: true,
        items: { include: { modifiers: true, menuItem: true } },
        kots: { include: { items: true, station: true } },
        payments: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async printerProfile(branchId: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: {
        printerPaperWidthMm: true,
        printerCodepage: true,
        printerColumns: true,
      },
    });
    return resolveProfile({
      paperWidthMm: branch?.printerPaperWidthMm,
      codepage: branch?.printerCodepage,
      columns: branch?.printerColumns,
    });
  }

  async getReceiptData(branchId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, branchId },
      include: {
        table: true,
        customer: true,
        items: { include: { modifiers: true } },
        payments: true,
        branch: { include: { restaurant: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  // Customer-facing channels (website / QR / integration) must never accept
  // an item from a category the owner switched off under "Show on website" —
  // hiding it from the menu listing alone would still let someone order it
  // with a known item id.
  private async assertOrderableOnWebsite(
    branchId: string,
    menuItemIds: string[],
  ) {
    const hidden = await this.prisma.menuItem.findMany({
      where: {
        id: { in: menuItemIds },
        branchId,
        category: { showOnWebsite: false },
      },
      select: { name: true },
    });
    if (hidden.length > 0) {
      throw new BadRequestException(
        `${hidden.map((h) => `"${h.name}"`).join(', ')} is not available for online ordering`,
      );
    }
  }

  private async getBranchTaxMode(branchId: string): Promise<TaxMode> {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { taxMode: true },
    });
    // Falls back to INCLUSIVE (the schema default, and the only mode that
    // existed before multi-region tax) if the branch somehow can't be
    // found here — createOrder/addItems already 404 earlier when the
    // branch itself is invalid, so this is just belt-and-suspenders.
    return branch?.taxMode ?? 'INCLUSIVE';
  }

  async createOrder(
    branchId: string,
    userId: string,
    dto: CreateOrderDto,
    options: {
      channel?: 'STAFF' | 'ONLINE';
      requireAcceptance?: boolean;
      clientRequestId?: string;
      integrationKeyId?: string;
      clientRequestHash?: string;
      externalSource?: string;
      externalOrderId?: string;
      externalCustomerRef?: string;
      /** Refuse the order when its item total is below this (website / API orders). */
      minOrderAmount?: number;
      /** Website pricing change from Settings (cheaper / costlier). */
      priceAdjust?: OnlinePriceAdjust | null;
      /**
       * A sale that already happened (taken on a phone with no connection and
       * sent later): stamped with when it was sold, and it never reaches the
       * kitchen, occupies a table or raises a "new order" alert.
       */
      historical?: { createdAt: Date };
      /** Table self-ordering: how the guest will pay, and whether the kitchen waits for an online payment. */
      payIntent?: 'CASH' | 'ONLINE';
      heldForPayment?: boolean;
    } = {},
  ) {
    const channel = options.channel ?? 'STAFF';
    // Online orders wait for a staff member to accept them unless this
    // branch is set to auto-confirm (Settings > Online orders).
    let acceptance: 'NOT_REQUIRED' | 'PENDING' | 'ACCEPTED' = 'NOT_REQUIRED';
    if (options.requireAcceptance) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { autoConfirmOrders: true },
      });
      acceptance = branch?.autoConfirmOrders ? 'ACCEPTED' : 'PENDING';
    }
    const menuItemIds = [...new Set(dto.items.map((i) => i.menuItemId))];
    if (channel === 'ONLINE')
      await this.assertOrderableOnWebsite(branchId, menuItemIds);
    const menuItems = await this.prisma.menuItem.findMany({
      where: { id: { in: menuItemIds }, branchId, isActive: true },
    });
    if (menuItems.length !== menuItemIds.length) {
      throw new BadRequestException(
        'One or more menu items are invalid for this branch',
      );
    }
    const adjust = options.priceAdjust ?? null;
    const menuItemById = new Map(
      menuItems.map((m) => [
        m.id,
        adjust
          ? {
              ...m,
              price: new Prisma.Decimal(
                adjustOnlinePrice(Number(m.price), adjust),
              ),
              halfPrice:
                m.halfPrice == null
                  ? null
                  : new Prisma.Decimal(
                      adjustOnlinePrice(Number(m.halfPrice), adjust),
                    ),
            }
          : m,
      ]),
    );
    const taxMode = await this.getBranchTaxMode(branchId);

    const modifierIds = [...new Set(dto.items.flatMap((i) => i.modifierIds))];
    const modifiers = await this.prisma.modifier.findMany({
      where: { id: { in: modifierIds }, isActive: true },
    });
    const modifierById = new Map(modifiers.map((m) => [m.id, m]));
    if (modifiers.length !== modifierIds.length) {
      throw new BadRequestException('One or more modifiers are invalid');
    }
    await this.validateModifierSelections(
      branchId,
      dto.items,
      channel === 'ONLINE',
    );

    // A client-supplied tableId/customerId that belongs to a different
    // branch/restaurant must never be trusted directly: without this check,
    // the order below would create a real FK link to another tenant's
    // table (and flip its status to OCCUPIED) or customer, and this
    // branch's own staff could then read that other tenant's table/customer
    // details back out via getOrder()/getReceiptData()'s `include`.
    if (dto.tableId) {
      const table = await this.prisma.table.findFirst({
        where: { id: dto.tableId, floor: { branchId } },
        select: { id: true },
      });
      if (!table) {
        throw new BadRequestException('Table is invalid for this branch');
      }
    }
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, branchId },
        select: { id: true },
      });
      if (!customer) {
        throw new BadRequestException('Customer is invalid for this branch');
      }
    }

    const lineInputs = dto.items.map((cartItem) =>
      this.buildLine(
        cartItem,
        menuItemById,
        modifierById,
        taxMode,
        channel !== 'ONLINE',
      ),
    );
    const totals = computeOrderTotals(lineInputs.map((l) => l.priced));
    if (options.minOrderAmount && totals.subtotal < options.minOrderAmount) {
      throw new BadRequestException(
        `Minimum order for online ordering is ₹${options.minOrderAmount}. Your items come to ₹${totals.subtotal}.`,
      );
    }

    // Delivery: the pincode must fall in one of this branch's active zones
    // and the item total must clear the zone's minimum. The zone's fee/ETA
    // are snapshotted onto the order.
    let delivery: Pick<
      Prisma.OrderUncheckedCreateInput,
      | 'deliveryZoneId'
      | 'deliveryFee'
      | 'deliveryAddress'
      | 'deliveryLat'
      | 'deliveryLng'
      | 'deliveryPlace'
      | 'deliveryPincode'
      | 'deliveryPhone'
      | 'deliveryStatus'
      | 'deliveryEtaAt'
    > | null = null;
    if (dto.type === 'DELIVERY') {
      // Zone rules only apply once a branch has defined zones. Until then
      // delivery orders behave as before (no fee, address may travel in the
      // notes), so existing website integrations keep working.
      const hasZones =
        (await this.prisma.deliveryZone.count({
          where: { branchId, isActive: true },
        })) > 0;
      if (hasZones && !dto.delivery) {
        throw new BadRequestException(
          'Delivery orders need an address, pincode and phone',
        );
      }
      delivery = {
        deliveryStatus: 'UNASSIGNED',
        deliveryAddress: dto.delivery?.address,
        deliveryLat: dto.delivery?.lat,
        deliveryLng: dto.delivery?.lng,
        deliveryPlace: dto.delivery?.place,
        deliveryPincode: dto.delivery?.pincode,
        deliveryPhone: dto.delivery?.phone,
      };
      if (hasZones && dto.delivery) {
        const zone = await this.prisma.deliveryZone.findFirst({
          where: {
            branchId,
            isActive: true,
            pincodes: { has: dto.delivery.pincode },
          },
        });
        if (!zone) {
          throw new BadRequestException(
            'Sorry, we do not deliver to that pincode',
          );
        }
        if (totals.subtotal < Number(zone.minOrderAmount)) {
          throw new BadRequestException(
            `Minimum order for ${zone.name} is ₹${Number(zone.minOrderAmount)}`,
          );
        }
        delivery.deliveryZoneId = zone.id;
        delivery.deliveryFee = zone.fee;
        delivery.deliveryEtaAt = new Date(
          Date.now() + zone.etaMinutes * 60_000,
        );
      }
    }
    let scheduledFor: Date | undefined;
    if (dto.scheduledFor) {
      scheduledFor = new Date(dto.scheduledFor);
      if (scheduledFor.getTime() < Date.now() + 10 * 60_000) {
        throw new BadRequestException(
          'Scheduled time must be at least 10 minutes from now',
        );
      }
    }

    const order = await this.prisma.$transaction(async (tx) => {
      // The number is chosen inside the transaction under a per-branch, per-day lock. Choosing it before (read the latest,
      // add one) let simultaneous orders pick the same number, and all but one were refused with a conflict.
      const orderNumber = await this.nextOrderNumber(branchId, tx);
      const created = await tx.order.create({
        data: {
          branchId,
          orderNumber,
          type: dto.type,
          channel,
          acceptance,
          payIntent: options.payIntent ?? null,
          heldForPayment: options.heldForPayment ?? false,
          tableId: dto.tableId,
          guestCount: dto.guestCount,
          customerId: dto.customerId,
          guestName: dto.guestName,
          notes: dto.notes,
          clientRequestId: options.clientRequestId,
          ...(options.historical
            ? { createdAt: options.historical.createdAt }
            : {}),
          integrationKeyId: options.integrationKeyId,
          clientRequestHash: options.clientRequestHash,
          externalSource: options.externalSource,
          externalOrderId: options.externalOrderId,
          externalCustomerRef: options.externalCustomerRef,
          createdById: userId,
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          discountAmount: 0,
          totalAmount: totals.subtotal,
          scheduledFor,
          ...(delivery
            ? {
                deliveryZoneId: delivery.deliveryZoneId,
                deliveryFee: delivery.deliveryFee,
                deliveryAddress: delivery.deliveryAddress,
                deliveryPincode: delivery.deliveryPincode,
                deliveryPhone: delivery.deliveryPhone,
                deliveryLat: delivery.deliveryLat,
                deliveryLng: delivery.deliveryLng,
                deliveryPlace: delivery.deliveryPlace,
                deliveryStatus: delivery.deliveryStatus,
                deliveryEtaAt: delivery.deliveryEtaAt,
              }
            : {}),
          items: {
            create: lineInputs.map((line) => ({
              menuItem: { connect: { id: line.menuItem.id } },
              nameSnapshot: line.menuItem.name,
              unitPriceSnapshot: line.menuItem.price,
              taxRateSnapshot: line.menuItem.taxRatePercent,
              quantity: line.cartItem.quantity,
              lineTotal: line.priced.lineTotal,
              kitchenNote: line.cartItem.kitchenNote,
              // Half / Full / Custom as ordered (the name also says it); kept so a line can be told apart later.
              portion: line.cartItem.portion ?? null,
              modifiers: {
                create: line.selectedModifiers.map((m) => ({
                  modifier: { connect: { id: m.id } },
                  nameSnapshot: m.name,
                  priceAdjSnapshot: m.priceAdjustment,
                })),
              },
            })),
          },
        },
        include: { items: true },
      });

      if (dto.tableId && !options.historical) {
        await tx.table.update({
          where: { id: dto.tableId },
          data: { status: 'OCCUPIED', statusSince: new Date() },
        });
      }

      // A pending online order must not reach the kitchen until accepted
      // (acceptOrder() generates the tickets then).
      // A scheduled order also waits: releaseDueScheduledOrders() sends it to
      // the kitchen shortly before its time.
      if (
        acceptance !== 'PENDING' &&
        !options.heldForPayment &&
        !this.isDeferred(scheduledFor) &&
        !options.historical
      ) {
        await this.generateKots(tx, created.id, branchId, created.items);
      }

      return created;
    });

    if (options.historical) return this.getOrder(branchId, order.id);

    // `acceptance` rides along so a kitchen screen can sound the alert for an
    // order that is waiting on a yes/no (it has no ticket to announce yet).
    this.realtime.emitToBranch(branchId, 'order.created', {
      id: order.id,
      acceptance,
    });

    const full = await this.getOrder(branchId, order.id);

    // "New order" is targeted by permission, not a hardcoded role — any
    // custom role holding kds.manage (the same key that gates the KDS
    // screens themselves, see packages/types/src/permissions.ts) gets it,
    // so a renamed/custom kitchen role never silently stops receiving
    // orders. Best-effort: a notification failure must never fail order
    // creation, which has already committed by this point — log and move on.
    try {
      const who = full.guestName ?? full.customer?.name ?? undefined;
      if (acceptance === 'PENDING') {
        // Needs a decision: goes to anyone who can accept/cancel orders.
        await this.notifications.notifyByPermission(branchId, 'orders.accept', {
          type: 'order.pending',
          title: 'New online order — accept?',
          body: `Order ${full.orderNumber} (${full.type.replace('_', ' ')})${who ? ` — ${who}` : ''} · ₹${Number(full.totalAmount)}`,
          entity: 'Order',
          entityId: full.id,
        });
      } else if (!options.heldForPayment) {
        await this.notifications.notifyByPermission(branchId, 'kds.manage', {
          type: 'order.new',
          title: channel === 'ONLINE' ? 'New online order' : 'New order',
          body: full.table
            ? `Order ${full.orderNumber} — Table ${full.table.number}`
            : `Order ${full.orderNumber} (${full.type})`,
          entity: 'Order',
          entityId: full.id,
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to send new-order notification for order ${full.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    void this.webhooks.emitForBranch(branchId, 'order.created', {
      orderId: full.id,
      orderNumber: full.orderNumber,
      type: full.type,
      channel: full.channel,
      total: Number(full.totalAmount),
      deliveryAddress: full.deliveryAddress,
      deliveryPhone: full.deliveryPhone,
      scheduledFor: full.scheduledFor,
    });

    return full;
  }

  async addItems(
    branchId: string,
    orderId: string,
    items: CartItemDto[],
    options: { enforceModifierLimits?: boolean; websiteOnly?: boolean } = {},
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: { items: true, payments: { select: { id: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.assertNoPayments(order);
    await this.validateModifierSelections(
      branchId,
      items,
      options.enforceModifierLimits ?? false,
    );
    if (order.status !== 'OPEN') {
      throw new BadRequestException('Order is not open — cannot add items');
    }

    const menuItemIds = [...new Set(items.map((i) => i.menuItemId))];
    if (options.websiteOnly)
      await this.assertOrderableOnWebsite(branchId, menuItemIds);
    const menuItems = await this.prisma.menuItem.findMany({
      where: { id: { in: menuItemIds }, branchId, isActive: true },
    });
    if (menuItems.length !== menuItemIds.length) {
      throw new BadRequestException(
        'One or more menu items are invalid for this branch',
      );
    }
    const menuItemById = new Map(menuItems.map((m) => [m.id, m]));
    const taxMode = await this.getBranchTaxMode(branchId);

    const modifierIds = [...new Set(items.flatMap((i) => i.modifierIds))];
    const modifiers = await this.prisma.modifier.findMany({
      where: { id: { in: modifierIds }, isActive: true },
    });
    const modifierById = new Map(modifiers.map((m) => [m.id, m]));
    if (modifiers.length !== modifierIds.length) {
      throw new BadRequestException('One or more modifiers are invalid');
    }

    const lineInputs = items.map((cartItem) =>
      this.buildLine(
        cartItem,
        menuItemById,
        modifierById,
        taxMode,
        !options.websiteOnly && !options.enforceModifierLimits,
      ),
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      // Re-check status and payments inside the transaction: the pre-flight
      // checks above ran before it, so a checkout committed in between could
      // have the order PAID while new lines and new totals are still written
      // under the pre-check assumptions (receipt ≠ money; the late lines are
      // never deducted from stock). CAS on the status: the write only lands
      // while the order is still OPEN. The updatedAt write is what makes
      // this a real UPDATE — with `data: {}` Prisma 6 updateMany performs no
      // write at all and always reports count 0, which would 409 every
      // legitimate addItems call.
      const guarded = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'OPEN',
          payments: { none: {} },
        },
        data: { updatedAt: new Date() },
      });
      if (guarded.count === 0) {
        throw new ConflictException(
          'Order was paid or closed while items were being added — reload',
        );
      }

      const newItems = await Promise.all(
        lineInputs.map((line) =>
          tx.orderItem.create({
            data: {
              orderId,
              menuItemId: line.menuItem.id,
              nameSnapshot: line.menuItem.name,
              unitPriceSnapshot: line.menuItem.price,
              taxRateSnapshot: line.menuItem.taxRatePercent,
              quantity: line.cartItem.quantity,
              lineTotal: line.priced.lineTotal,
              kitchenNote: line.cartItem.kitchenNote,
              // Half / Full / Custom as ordered (the name also says it); kept so a line can be told apart later.
              portion: line.cartItem.portion ?? null,
              modifiers: {
                create: line.selectedModifiers.map((m) => ({
                  modifier: { connect: { id: m.id } },
                  nameSnapshot: m.name,
                  priceAdjSnapshot: m.priceAdjustment,
                })),
              },
            },
          }),
        ),
      );

      const allLines = [...order.items, ...newItems].map((item) =>
        priceLine({
          quantity: item.quantity,
          unitPriceInclusive: Number(item.lineTotal) / item.quantity,
          taxRatePercent: Number(item.taxRateSnapshot),
        }),
      );
      const totals = computeOrderTotals(allLines);

      const result = await tx.order.update({
        where: { id: orderId },
        data: {
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.subtotal,
        },
      });
      // An order still waiting for its online payment sends nothing to the kitchen, including extra rounds.
      if (!order.heldForPayment)
        await this.generateKots(tx, orderId, branchId, newItems);

      return result;
    });

    this.realtime.emitToBranch(branchId, 'order.updated', { id: orderId });
    return this.getOrder(branchId, updated.id);
  }

  // Realistic floor rule: once the kitchen has actually started cooking (or
  // finished) any ticket, the order can no longer be cancelled from the
  // floor — food already in progress must be voided/wasted through
  // inventory instead, not silently disappeared. Cancelling is only safe
  // while every KOT is still NEW/ACCEPTED (queued, not yet fired).
  // Dashboard Orders page. `tab` picks the lifecycle bucket; `channel`/`type`
  // are the Online/Offline and Takeaway/Delivery/Dine-in classifiers.
  async listForManagement(
    branchId: string,
    filters: {
      tab?: 'pending' | 'active' | 'history';
      channel?: 'STAFF' | 'ONLINE';
      type?: string;
    },
  ) {
    const tab = filters.tab ?? 'active';
    const statusWhere: Prisma.OrderWhereInput =
      tab === 'pending'
        ? { status: 'OPEN', acceptance: 'PENDING' }
        : tab === 'active'
          ? {
              status: { in: ['OPEN', 'BILLED'] },
              acceptance: { not: 'PENDING' },
            }
          : {
              OR: [
                { status: { in: ['PAID', 'CANCELLED'] } },
                { acceptance: 'REJECTED' },
              ],
              createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
            };
    return this.prisma.order.findMany({
      where: {
        branchId,
        ...statusWhere,
        ...(filters.channel ? { channel: filters.channel } : {}),
        ...(filters.type ? { type: filters.type as never } : {}),
      },
      include: { table: true, customer: true, items: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /**
   * Table self-ordering with online payment: the order waited for the money. Once it is paid (or staff decide to
   * take it anyway) this sends it to the kitchen, exactly once. Returns false if there was nothing to release.
   */
  async releaseHeldOrder(branchId: string, orderId: string): Promise<boolean> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: { items: true },
    });
    if (!order || !order.heldForPayment || order.status === 'CANCELLED')
      return false;
    const released = await this.prisma.$transaction(async (tx) => {
      const flipped = await tx.order.updateMany({
        where: {
          id: orderId,
          heldForPayment: true,
          status: { not: 'CANCELLED' },
        },
        data: { heldForPayment: false },
      });
      if (flipped.count === 0) return false;
      await this.generateKots(tx, orderId, branchId, order.items);
      return true;
    });
    if (!released) return false;
    this.realtime.emitToBranch(branchId, 'order.created', {
      id: orderId,
      acceptance: order.acceptance,
    });
    this.realtime.emitToBranch(branchId, 'kot.updated', { orderId });
    try {
      await this.notifications.notifyByPermission(branchId, 'kds.manage', {
        type: 'order.new',
        title: 'New table order (paid)',
        body: `Order ${order.orderNumber}`,
        entity: 'Order',
        entityId: orderId,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to notify the kitchen about order ${orderId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    await this.audit.record({
      userId: null,
      action: 'order.released_to_kitchen',
      entity: 'Order',
      entityId: orderId,
      metadata: { reason: 'payment confirmed or staff released' },
    });
    return true;
  }

  async acceptOrder(branchId: string, orderId: string, userId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'OPEN' || order.acceptance !== 'PENDING') {
      throw new ConflictException(
        order.acceptance === 'ACCEPTED'
          ? 'This order was already accepted'
          : order.acceptance === 'REJECTED' || order.status === 'CANCELLED'
            ? 'This order was already declined or cancelled'
            : 'This order is not waiting for acceptance',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      // Compare-and-set: two staff tapping Accept at once (or a double tap)
      // must not both pass, or the kitchen would get the tickets twice.
      const flipped = await tx.order.updateMany({
        where: { id: orderId, status: 'OPEN', acceptance: 'PENDING' },
        data: {
          acceptance: 'ACCEPTED',
          acceptedAt: new Date(),
          acceptedById: userId,
        },
      });
      if (flipped.count === 0) {
        throw new ConflictException(
          'This order was just accepted or declined by someone else',
        );
      }
      if (!this.isDeferred(order.scheduledFor ?? undefined)) {
        await this.generateKots(tx, orderId, branchId, order.items);
      }
    });
    this.realtime.emitToBranch(branchId, 'order.updated', {
      id: orderId,
      acceptance: 'ACCEPTED',
    });
    this.realtime.emitToBranch(branchId, 'kot.updated', { orderId });
    await this.audit.record({
      userId,
      action: 'order.accepted',
      entity: 'Order',
      entityId: orderId,
      metadata: { orderNumber: order.orderNumber, type: order.type },
    });
    try {
      await this.notifications.notifyByPermission(branchId, 'kds.manage', {
        type: 'order.new',
        title: 'New online order',
        body: `Order ${order.orderNumber} (${order.type.replace('_', ' ')})`,
        entity: 'Order',
        entityId: orderId,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to notify kitchen of accepted order ${orderId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return this.getOrder(branchId, orderId);
  }

  // Declining an incoming order. The order is kept (acceptance REJECTED,
  // status CANCELLED, source ONLINE_DECLINED) with who declined it and why;
  // nothing is deleted.
  async rejectOrder(
    branchId: string,
    orderId: string,
    userId: string,
    reason: string,
  ) {
    return this.withdrawOrder(branchId, orderId, userId, {
      reason,
      source: 'ONLINE_DECLINED',
      declineIncoming: true,
    });
  }

  // Permanently removes finished (PAID / CANCELLED) orders. Admin-only twice
  // over — the orders.delete permission AND an OWNER/ADMINISTRATOR role — and
  // the caller must re-enter their own password. Each removed order leaves an
  // audit row carrying a snapshot so the sale can still be reconstructed.
  async deleteFinishedOrders(
    branchId: string,
    actor: SessionUser,
    orderIds: string[],
    password: string,
  ) {
    if (!['OWNER', 'ADMINISTRATOR'].includes(actor.roleName)) {
      throw new ForbiddenException('Only an admin can delete transactions');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { passwordHash: true },
    });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new ForbiddenException('Incorrect admin password');
    }

    const ids = [...new Set(orderIds)];
    const orders = await this.prisma.order.findMany({
      where: { id: { in: ids }, branchId },
      include: { items: true, payments: true },
    });
    if (orders.length !== ids.length) {
      throw new NotFoundException('Some selected transactions no longer exist');
    }
    const live = orders.filter(
      (o) => !['PAID', 'CANCELLED'].includes(o.status),
    );
    if (live.length > 0) {
      throw new BadRequestException(
        `Only finished transactions can be deleted — ${live
          .map((o) => `#${o.orderNumber}`)
          .join(', ')} still in progress`,
      );
    }

    const invoiced = await this.verifactu.ordersWithRecords(ids);
    if (invoiced.length > 0) {
      throw new BadRequestException(
        'Sales with a VERI*FACTU invoice cannot be deleted - the fiscal log must keep them. Refund the sale instead.',
      );
    }

    // Same protection on the Greek side: a myDATA receipt (any state — a
    // PENDING row is still an obligation to submit) pins its order.
    const withMyData = await this.prisma.myDataReceipt.findMany({
      where: { orderId: { in: ids } },
      select: { orderId: true },
      distinct: ['orderId'],
    });
    if (withMyData.length > 0) {
      throw new BadRequestException(
        'Sales with a myDATA receipt cannot be deleted — the fiscal log must keep them. Refund the sale instead.',
      );
    }

    // Refund rows are money that really left the till; deleting the sale
    // would orphan that ledger entry. Refunds must be reversed (and the
    // reversal is itself fiscal) before the transaction history loses them.
    const refunded = await this.prisma.refund.findMany({
      where: { orderId: { in: ids } },
      select: { orderId: true },
      distinct: ['orderId'],
    });
    if (refunded.length > 0) {
      throw new BadRequestException(
        'Sales with refunds cannot be deleted — the refund trail must stay complete. Reverse the refund first.',
      );
    }

    // A closed month is frozen — refund() refuses it via monthlyLock and so
    // must the deletion, otherwise the frozen MonthlyClosing snapshot drifts
    // silently against the live data.
    for (const o of orders) {
      await this.monthlyLock.assertInstantOpen(branchId, o.createdAt);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.auditLog.createMany({
        data: orders.map((o) => ({
          userId: actor.id,
          action: 'order.deleted',
          entity: 'Order',
          entityId: o.id,
          metadata: {
            orderNumber: o.orderNumber,
            status: o.status,
            type: o.type,
            totalAmount: o.totalAmount.toString(),
            createdAt: o.createdAt.toISOString(),
            items: o.items.map((i) => `${i.quantity}x ${i.nameSnapshot}`),
            payments: o.payments.map((p) => ({
              method: p.method,
              amount: p.amount.toString(),
            })),
          },
        })),
      });
      await tx.order.deleteMany({ where: { id: { in: ids }, branchId } });
    });
    this.realtime.emitToBranch(branchId, 'order.deleted', { orderIds: ids });
    return { deleted: ids.length };
  }

  // Frees a table only when nothing else is still open on it. Two bills can
  // share a table (a second round opened separately, a QR order), so "this
  // order is done" must not blank the table out from under the other one.
  private async releaseTableIfIdle(
    tx: Prisma.TransactionClient,
    tableId: string | null,
    exceptOrderId: string,
  ) {
    if (!tableId) return;
    const stillOpen = await tx.order.count({
      where: { tableId, status: 'OPEN', id: { not: exceptOrderId } },
    });
    if (stillOpen === 0) {
      await tx.table.update({
        where: { id: tableId },
        data: { status: 'AVAILABLE', statusSince: new Date() },
      });
      // The next guests at this table need a fresh code: the old code and every phone that held it stop working.
      await tx.tableSession.updateMany({
        where: { tableId, status: 'ACTIVE' },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
          closedReason: 'Table cleared',
        },
      });
    }
  }

  async printerTarget(branchId: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: {
        printerConnection: true,
        printerHost: true,
        printerPort: true,
      },
    });
    return (
      branch ?? {
        printerConnection: 'USB',
        printerHost: null,
        printerPort: 9100,
      }
    );
  }

  // Cancels an unpaid order. Rules (unchanged): only OPEN orders, and not
  // once the kitchen has started cooking. An OPEN order has taken no payment
  // and no stock (stock leaves at checkout), so there is nothing to reverse;
  // paid orders go through refund() instead. The status flip is conditional on
  // OPEN, so a checkout racing this call can never end up both PAID and
  // CANCELLED.
  async cancelOrder(
    branchId: string,
    orderId: string,
    userId: string,
    reason?: string,
    options: { source?: 'STAFF' | 'CUSTOMER'; confirmStarted?: boolean } = {},
  ) {
    return this.withdrawOrder(branchId, orderId, userId, {
      reason,
      source: options.source ?? 'STAFF',
      confirmStarted: options.confirmStarted,
    });
  }

  // The one path that takes an order off the floor, whoever asked for it:
  // staff, the guest, the kitchen refusing the only ticket, or a declined
  // online order. The record always stays (status CANCELLED + source + reason
  // + who/when + audit row); money and stock are untouched because neither
  // has moved before payment.
  private async withdrawOrder(
    branchId: string,
    orderId: string,
    userId: string,
    options: {
      reason?: string;
      source: 'STAFF' | 'CUSTOMER' | 'KITCHEN_REJECTED' | 'ONLINE_DECLINED';
      confirmStarted?: boolean;
      declineIncoming?: boolean;
    },
  ) {
    const reason = options.reason?.trim() || undefined;
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: { kots: true, payments: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (options.declineIncoming) {
      if (order.status !== 'OPEN' || order.acceptance !== 'PENDING') {
        throw new ConflictException(
          'This order is not waiting for acceptance - it may already have been accepted or declined',
        );
      }
    } else if (order.status !== 'OPEN') {
      throw new BadRequestException(
        order.status === 'PAID'
          ? 'This bill is already paid - use Refund to reverse it'
          : 'Only an open order can be cancelled',
      );
    }
    if (order.payments.length > 0) {
      throw new BadRequestException(
        'This order already has a payment - refund it instead of cancelling',
      );
    }
    const statuses = order.kots.map((k) => k.status);
    if (statuses.includes('SERVED')) {
      throw new BadRequestException(
        'Part of this order was already served - remove the items that were not served instead of cancelling it',
      );
    }
    const alreadyStarted = statuses.some((st) =>
      (KOT_STARTED_STATUSES as readonly string[]).includes(st),
    );
    if (alreadyStarted && !options.confirmStarted) {
      throw new ConflictException({
        statusCode: 409,
        code: 'KITCHEN_STARTED',
        message:
          'The kitchen has already started this order. Confirm to cancel it anyway - the food in progress will be wasted.',
      });
    }
    const pastNew = statuses.some((st) => st !== 'NEW' && st !== 'CANCELLED');
    if (!reason && (pastNew || options.declineIncoming)) {
      throw new BadRequestException('A reason is required');
    }

    await this.prisma.$transaction(async (tx) => {
      const flipped = await tx.order.updateMany({
        where: {
          id: orderId,
          status: 'OPEN',
          ...(options.declineIncoming ? { acceptance: 'PENDING' } : {}),
        },
        data: {
          status: 'CANCELLED',
          cancelReason: reason ?? null,
          cancelledAt: new Date(),
          cancelledById: userId,
          cancelSource: options.source,
          ...(options.declineIncoming ? { acceptance: 'REJECTED' } : {}),
        },
      });
      if (flipped.count === 0) {
        throw new ConflictException(
          'This order was just paid or changed - refresh and check it',
        );
      }
      // The status CAS above passes for a PARTIAL payment (the order stays
      // OPEN), so the payment check made before the transaction can go stale.
      // Re-read it here and roll back if money landed in between — otherwise
      // payment rows survive on a CANCELLED order.
      const paid = await tx.payment.count({ where: { orderId } });
      if (paid > 0) {
        throw new ConflictException(
          'A payment was just recorded on this order - refund it instead of cancelling',
        );
      }
      await tx.kot.updateMany({
        where: {
          orderId,
          status: { notIn: ['SERVED', 'CANCELLED', 'REJECTED'] },
        },
        data: { status: 'CANCELLED' },
      });
      await tx.kotItem.updateMany({
        where: {
          kot: { orderId },
          status: { notIn: ['SERVED', 'CANCELLED'] },
        },
        data: { status: 'CANCELLED' },
      });
      await this.releaseTableIfIdle(tx, order.tableId, orderId);
    });

    this.emitOrderWithdrawn(branchId, orderId, order.tableId);

    await this.audit.record({
      userId,
      action: options.declineIncoming ? 'order.declined' : 'order.cancelled',
      entity: 'Order',
      entityId: orderId,
      metadata: {
        orderNumber: order.orderNumber,
        tableId: order.tableId,
        type: order.type,
        source: options.source,
        reason: reason ?? null,
        kitchenStarted: alreadyStarted,
        ticketStatuses: statuses,
        total: order.totalAmount.toString(),
      },
    });
    void this.webhooks.emitForBranch(branchId, 'order.cancelled', {
      orderId,
      orderNumber: order.orderNumber,
      type: order.type,
    });

    return this.getOrder(branchId, orderId);
  }

  private emitOrderWithdrawn(
    branchId: string,
    orderId: string,
    tableId: string | null,
  ) {
    this.realtime.emitToBranch(branchId, 'order.updated', {
      id: orderId,
      status: 'CANCELLED',
    });
    this.realtime.emitToBranch(branchId, 'kot.updated', { orderId });
    if (tableId) {
      this.realtime.emitToBranch(branchId, 'table.updated', { id: tableId });
    }
  }

  private async recomputeTotals(tx: Prisma.TransactionClient, orderId: string) {
    const items = await tx.orderItem.findMany({ where: { orderId } });
    const totals = computeOrderTotals(
      items.map((item) =>
        priceLine({
          quantity: item.quantity,
          unitPriceInclusive: Number(item.lineTotal) / item.quantity,
          taxRatePercent: Number(item.taxRateSnapshot),
        }),
      ),
    );
    await tx.order.update({
      where: { id: orderId },
      data: {
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.subtotal,
      },
    });
  }

  private async editableOrder(branchId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: { items: true, payments: { select: { id: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'OPEN') {
      throw new BadRequestException(
        order.status === 'PAID'
          ? 'This bill is paid and cannot be edited - use Refund to correct it'
          : 'Only an open bill can be edited',
      );
    }
    this.assertNoPayments(order);
    return order;
  }

  // Once a part-payment is on a bill its figures are fixed (see resolveBill),
  // so lines can no longer be added, changed or removed under it.
  /** Same rule as assertNoPayments, re-checked inside a transaction. */
  private async assertNoPaymentsTx(
    tx: Prisma.TransactionClient,
    orderId: string,
  ) {
    const n = await tx.payment.count({ where: { orderId } });
    if (n > 0) {
      throw new ConflictException(
        'A payment is already on this bill - its items can no longer change',
      );
    }
  }

  /**
   * Re-check the order status inside the transaction. The pre-flight checks
   * (editableOrder/addItems) run outside it, so a checkout committed in
   * between must abort the mutation before any line or total is written.
   */
  private async assertOrderStillOpenTx(
    tx: Prisma.TransactionClient,
    orderId: string,
  ) {
    const row = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });
    if (!row || row.status !== 'OPEN') {
      throw new ConflictException(
        'This order was just paid or closed - refresh and reload it',
      );
    }
  }

  private assertNoPayments(order: { payments: unknown[] }) {
    if (order.payments.length > 0) {
      throw new ConflictException(
        'A payment has already been taken on this bill - settle the balance, or refund, before changing the items',
      );
    }
  }

  // Header corrections on an open bill. Moving to another table keeps the
  // order (and its tickets) intact and fixes both tables' status together.
  async updateOrder(
    branchId: string,
    orderId: string,
    userId: string,
    dto: UpdateOrderDto,
  ) {
    const order = await this.editableOrder(branchId, orderId);

    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, branchId },
        select: { id: true },
      });
      if (!customer) throw new BadRequestException('Customer not found');
    }

    const moving = dto.tableId && dto.tableId !== order.tableId;
    if (moving) {
      if (order.type !== 'DINE_IN') {
        throw new BadRequestException('Only dine-in bills have a table');
      }
      const target = await this.prisma.table.findFirst({
        where: { id: dto.tableId, floor: { branchId } },
      });
      if (!target) throw new BadRequestException('Table not found');
      if (target.status === 'OUT_OF_SERVICE') {
        throw new BadRequestException('That table is out of service');
      }
      const occupant = await this.prisma.order.findFirst({
        where: { tableId: target.id, status: 'OPEN', id: { not: orderId } },
        select: { orderNumber: true },
      });
      if (occupant) {
        throw new ConflictException(
          `That table already has open bill #${occupant.orderNumber} - merge the bills instead`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: orderId },
        data: {
          ...(moving ? { tableId: dto.tableId } : {}),
          ...(dto.guestName !== undefined ? { guestName: dto.guestName } : {}),
          ...(dto.guestCount !== undefined
            ? { guestCount: dto.guestCount }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.customerId !== undefined
            ? { customerId: dto.customerId }
            : {}),
        },
      });
      if (moving) {
        await tx.table.update({
          where: { id: dto.tableId },
          data: { status: 'OCCUPIED', statusSince: new Date() },
        });
        await this.releaseTableIfIdle(tx, order.tableId, orderId);
      }
    });

    this.realtime.emitToBranch(branchId, 'order.updated', { id: orderId });
    this.realtime.emitToBranch(branchId, 'kot.updated', { orderId });
    if (moving) {
      for (const id of [order.tableId, dto.tableId]) {
        if (id) this.realtime.emitToBranch(branchId, 'table.updated', { id });
      }
    }
    await this.audit.record({
      userId,
      action: moving ? 'order.table_changed' : 'order.edited',
      entity: 'Order',
      entityId: orderId,
      metadata: {
        orderNumber: order.orderNumber,
        changes: dto as unknown as Prisma.InputJsonValue,
        fromTableId: order.tableId,
      },
    });
    return this.getOrder(branchId, orderId);
  }

  // The kitchen must not lose track of food it is already making, so a line
  // can only be lowered/removed while its ticket is still queued.
  private async assertLineNotStarted(
    tx: Prisma.TransactionClient,
    itemId: string,
  ) {
    const started = await tx.kotItem.findFirst({
      where: {
        orderItemId: itemId,
        OR: [
          { status: { in: ['PREPARING', 'READY', 'SERVED'] } },
          { kot: { status: { in: ['PREPARING', 'READY', 'SERVED'] } } },
        ],
      },
    });
    if (started) {
      throw new ConflictException(
        'The kitchen has already started this item - it can no longer be changed here',
      );
    }
  }

  async updateOrderItem(
    branchId: string,
    orderId: string,
    itemId: string,
    userId: string,
    dto: UpdateOrderItemDto,
  ) {
    const order = await this.editableOrder(branchId, orderId);
    const item = order.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Item not found on this bill');
    if (dto.quantity > item.quantity) {
      throw new BadRequestException(
        'To order more, add the item again so the kitchen gets a new ticket',
      );
    }
    if (dto.quantity === item.quantity) return this.getOrder(branchId, orderId);

    await this.prisma.$transaction(async (tx) => {
      // A part-payment can land between editableOrder() and here; the bill's
      // figures are frozen once money is on it, so re-check under the tx.
      await this.assertNoPaymentsTx(tx, orderId);
      await this.assertOrderStillOpenTx(tx, orderId);
      await this.assertLineNotStarted(tx, itemId);
      const unit = Number(item.lineTotal) / item.quantity;
      await tx.orderItem.update({
        where: { id: itemId },
        data: {
          quantity: dto.quantity,
          lineTotal: round2(unit * dto.quantity),
        },
      });
      await this.recomputeTotals(tx, orderId);
    });

    this.realtime.emitToBranch(branchId, 'order.updated', { id: orderId });
    this.realtime.emitToBranch(branchId, 'kot.updated', { orderId });
    await this.audit.record({
      userId,
      action: 'order.item_changed',
      entity: 'Order',
      entityId: orderId,
      metadata: {
        orderNumber: order.orderNumber,
        item: item.nameSnapshot,
        from: item.quantity,
        to: dto.quantity,
        reason: dto.reason ?? null,
      },
    });
    return this.getOrder(branchId, orderId);
  }

  async removeOrderItem(
    branchId: string,
    orderId: string,
    itemId: string,
    userId: string,
    reason: string,
  ) {
    const order = await this.editableOrder(branchId, orderId);
    const item = order.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Item not found on this bill');
    if (order.items.length === 1) {
      throw new BadRequestException(
        'This is the only item - cancel the order instead',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await this.assertNoPaymentsTx(tx, orderId);
      await this.assertOrderStillOpenTx(tx, orderId);
      await this.assertLineNotStarted(tx, itemId);
      await tx.orderItem.delete({ where: { id: itemId } });
      // A ticket left with nothing on it is cancelled, not left dangling.
      const empty = await tx.kot.findMany({
        where: { orderId, items: { none: {} }, status: { not: 'CANCELLED' } },
        select: { id: true },
      });
      if (empty.length > 0) {
        await tx.kot.updateMany({
          where: { id: { in: empty.map((k) => k.id) } },
          data: { status: 'CANCELLED' },
        });
      }
      await this.recomputeTotals(tx, orderId);
    });

    this.realtime.emitToBranch(branchId, 'order.updated', { id: orderId });
    this.realtime.emitToBranch(branchId, 'kot.updated', { orderId });
    await this.audit.record({
      userId,
      action: 'order.item_removed',
      entity: 'Order',
      entityId: orderId,
      metadata: {
        orderNumber: order.orderNumber,
        item: item.nameSnapshot,
        quantity: item.quantity,
        lineTotal: item.lineTotal.toString(),
        reason,
      },
    });
    return this.getOrder(branchId, orderId);
  }

  async previewDiscount(
    branchId: string,
    orderId: string,
    couponCode?: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId, status: 'OPEN' },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Open order not found');
    const subtotal = round2(
      order.items.reduce((sum, i) => sum + Number(i.lineTotal), 0),
    );
    const d = await this.marketing.resolveCheckoutDiscount(
      branchId,
      subtotal,
      couponCode,
    );
    return {
      amount: d.amount,
      couponCode: d.couponCode ?? null,
      promotionName: d.promotionName ?? null,
    };
  }

  // Everything that decides what a bill comes to, from the order as it stands
  // plus what the cashier entered. Once a payment has been taken the figures
  // are locked to what was stored then (a later round of payments must settle
  // the same bill), and further adjustments are refused rather than ignored.
  private async resolveBill(
    branchId: string,
    order: Prisma.OrderGetPayload<{
      include: { items: true; payments: true; customer: true };
    }>,
    adj: BillPreviewDto,
    customerId: string | null,
  ) {
    const paid = round2(
      order.payments.reduce((sum, p) => sum + Number(p.amount), 0),
    );
    const locked = order.payments.length > 0;
    const asked =
      (adj.discountPercent ?? 0) > 0 ||
      (adj.discountFlat ?? 0) > 0 ||
      (adj.tipAmount ?? 0) > 0 ||
      (adj.loyaltyPointsToRedeem ?? 0) > 0 ||
      !!adj.couponCode;

    if (locked) {
      if (asked) {
        throw new BadRequestException(
          'Discount, tip and loyalty points are locked once a payment has been taken on this bill',
        );
      }
      const bill: Bill = {
        subtotal: Number(order.subtotal),
        discountAmount: Number(order.discountAmount),
        discountPercent: discountPercentOf(
          Number(order.subtotal),
          Number(order.discountAmount),
        ),
        taxAmount: Number(order.taxAmount),
        loyaltyDiscountAmount: Number(order.loyaltyDiscountAmount),
        tipAmount: Number(order.tipAmount),
        deliveryFee: Number(order.deliveryFee),
        totalDue: Number(order.totalAmount),
      };
      return {
        bill,
        locked,
        paid,
        auto: { amount: 0 } as {
          amount: number;
          couponId?: string;
          couponCode?: string | null;
          promotionName?: string | null;
        },
        pointsToRedeem: order.loyaltyPointsRedeemed,
      };
    }

    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      include: { restaurant: true },
    });
    const lines = order.items.map((item) =>
      priceLine({
        quantity: item.quantity,
        unitPriceInclusive: Number(item.lineTotal) / item.quantity,
        taxRatePercent: Number(item.taxRateSnapshot),
      }),
    );
    // Coupon / happy-hour discount, worked out on the bill's own subtotal and
    // added to any manual discount. A bad coupon code throws here, before
    // anything is charged.
    const auto = await this.marketing.resolveCheckoutDiscount(
      branchId,
      round2(lines.reduce((sum, l) => sum + l.lineTotal, 0)),
      adj.couponCode,
    );
    // Points a guest asked to use when ordering online apply here unless staff
    // choose otherwise; they are capped at the balance so an out-of-date
    // request can never block taking payment.
    const pointsToRedeem =
      adj.loyaltyPointsToRedeem ??
      Math.min(order.requestedRedeemPoints, order.customer?.loyaltyPoints ?? 0);
    if (pointsToRedeem > 0 && !customerId) {
      throw new BadRequestException(
        'Cannot redeem loyalty points without a customer on the order',
      );
    }
    const bill = computeBill({
      lines,
      discountPercent: adj.discountPercent,
      discountFlat: adj.discountFlat,
      autoDiscount: auto.amount,
      loyaltyDiscountRequested:
        pointsToRedeem * Number(branch.restaurant.loyaltyPointValue),
      tip: adj.tipAmount,
      deliveryFee: Number(order.deliveryFee),
    });
    return { bill, locked, paid, auto, pointsToRedeem };
  }

  // The figures a bill would settle at right now - what the Print Bill button
  // and the payment summary show. Read-only: nothing is saved, no status
  // changes, so it can be run any number of times.
  async previewBill(branchId: string, orderId: string, adj: BillPreviewDto) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: { items: true, payments: true, customer: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === 'CANCELLED') {
      throw new BadRequestException('This order was cancelled');
    }
    if (order.status === 'PAID') {
      const total = Number(order.totalAmount);
      return {
        locked: true,
        status: order.status,
        subtotal: Number(order.subtotal),
        discountAmount: Number(order.discountAmount),
        discountPercent: discountPercentOf(
          Number(order.subtotal),
          Number(order.discountAmount),
        ),
        discountType: order.discountType,
        discountValue: order.discountValue ? Number(order.discountValue) : null,
        couponCode: order.couponCode,
        promotionName: order.promotionName,
        taxAmount: Number(order.taxAmount),
        loyaltyPointsRedeemed: order.loyaltyPointsRedeemed,
        loyaltyDiscountAmount: Number(order.loyaltyDiscountAmount),
        tipAmount: Number(order.tipAmount),
        deliveryFee: Number(order.deliveryFee),
        totalDue: total,
        amountPaid: total,
        balanceDue: 0,
      };
    }
    const customerId = order.customerId;
    const { bill, locked, paid, auto, pointsToRedeem } = await this.resolveBill(
      branchId,
      order,
      adj,
      customerId,
    );
    const entry = locked
      ? order.discountType
        ? {
            type: order.discountType,
            value: Number(order.discountValue ?? 0),
          }
        : null
      : manualDiscountEntry(adj.discountPercent ?? 0, adj.discountFlat ?? 0);
    return {
      locked,
      status: order.status,
      ...bill,
      discountType: entry?.type ?? null,
      discountValue: entry?.value ?? null,
      couponCode: locked ? order.couponCode : (auto.couponCode ?? null),
      promotionName: locked
        ? order.promotionName
        : (auto.promotionName ?? null),
      loyaltyPointsRedeemed:
        bill.loyaltyDiscountAmount > 0 ? pointsToRedeem : 0,
      amountPaid: paid,
      balanceDue: Math.max(round2(bill.totalDue - paid), 0),
    };
  }

  // -------------------------------------------------------------------------
  // Bill split
  // -------------------------------------------------------------------------
  //
  // "Split bill" lets a table's guests pay their own share instead of one
  // person settling everything. The cashier groups the order's lines into
  // labelled groups (one guest each); a group's balance is its pro-rata slice
  // of the order total — the same share of the discount, tip and delivery as
  // its share of the subtotal (see splitBillShares). The ORDER stays the unit
  // of sale: its own totalDue, tax and fiscal record are unchanged, and every
  // payment (group or master) still sums into the order exactly as before.
  //
  // Why one fiscal document per order, not per group: myDATA / VERI*FACTU
  // documents are keyed to the order's own number and priced from the order's
  // lines. Issuing a separate document per group would split that order number
  // across several documents and break the single-document identity the
  // recordPaidOrder idempotency check relies on. So the fiscal record is
  // written ONCE, in the transaction that settles the LAST outstanding group,
  // with chargeItems = all the order's lines. The paper marks on each group's
  // slip are a POS convenience, not separate taxable documents.

  /**
   * The order's split, as the checkout screen needs it: the groups with their
   * balances, the lines not yet assigned to any group, and whether the split
   * is editable (it is not, once any payment exists). When no groups are
   * defined this returns `split: null` and the caller shows the normal bill.
   *
   * Read-only: nothing is written, so it is safe to poll.
   */
  async getOrderSplit(branchId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: {
        items: {
          select: {
            id: true,
            nameSnapshot: true,
            quantity: true,
            lineTotal: true,
            splitGroupId: true,
          },
        },
        payments: { select: { amount: true, splitGroupId: true } },
        splitGroups: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const subtotal = Number(order.subtotal);
    const discountAmount = Number(order.discountAmount);
    const tipAmount = Number(order.tipAmount);
    // For an OPEN order this is the bill's current total; for a PAID one it is
    // the locked amount that was actually charged. Either way the group shares
    // are drawn from the figures that are (or will be) on the order.
    const totalDue =
      round2(subtotal - discountAmount - Number(order.loyaltyDiscountAmount)) +
      tipAmount +
      Number(order.deliveryFee);
    // When a payment has already locked the bill, prefer the stored total — it
    // is the authoritative amount, including anything the preview would have
    // computed differently before locking.
    const effectiveTotal =
      order.payments.length > 0 ? Number(order.totalAmount) : totalDue;

    const lineSumByGroup = new Map<string, number>();
    const unassigned: {
      id: string;
      name: string;
      quantity: number;
      lineTotal: number;
    }[] = [];
    for (const item of order.items) {
      const lineTotal = Number(item.lineTotal);
      if (item.splitGroupId) {
        lineSumByGroup.set(
          item.splitGroupId,
          (lineSumByGroup.get(item.splitGroupId) ?? 0) + lineTotal,
        );
      } else {
        unassigned.push({
          id: item.id,
          name: item.nameSnapshot,
          quantity: item.quantity,
          lineTotal: round2(lineTotal),
        });
      }
    }

    const paidByGroup: Record<string, number> = {};
    for (const p of order.payments) {
      if (!p.splitGroupId) continue;
      paidByGroup[p.splitGroupId] = round2(
        (paidByGroup[p.splitGroupId] ?? 0) + Number(p.amount),
      );
    }

    const shares = splitBillShares({
      groups: order.splitGroups.map((g) => ({
        id: g.id,
        label: g.label,
        lineSum: lineSumByGroup.get(g.id) ?? 0,
      })),
      subtotal,
      discountAmount,
      tipAmount,
      totalDue: effectiveTotal,
      amountPaidByGroup: paidByGroup,
    });

    const shareById = new Map(shares.map((sh) => [sh.id, sh]));
    const canEdit = order.payments.length === 0 && order.status === 'OPEN';

    return {
      orderId: order.id,
      status: order.status,
      canEdit,
      // True once every group (and no unassigned line) is settled — the point
      // at which the next group payment will close the order.
      settled:
        shares.length > 0 &&
        unassigned.length === 0 &&
        shares.every((sh) => sh.balance <= 0),
      groups: order.splitGroups.map((g) => {
        const share = shareById.get(g.id);
        return {
          id: g.id,
          label: g.label,
          note: g.note,
          itemIds: order.items
            .filter((i) => i.splitGroupId === g.id)
            .map((i) => i.id),
          groupTotal: share?.groupTotal ?? 0,
          shareOfDiscounts: share?.shareOfDiscounts ?? 0,
          shareOfTip: share?.shareOfTip ?? 0,
          paid: round2(paidByGroup[g.id] ?? 0),
          balance: share?.balance ?? 0,
        };
      }),
      unassigned,
    };
  }

  /**
   * Saves the split arrangement (replace-all). The body carries the complete
   * desired set of groups with their lines; the server deletes the existing
   * groups and recreates them, then reassigns every line to exactly the group
   * the body put it in (or clears it). This is only allowed while the order
   * has NO payments: once guests start paying, the split a payment was taken
   * against must not silently change (a later group could be asked for a
   * different amount than the one it already partly paid).
   */
  async saveOrderSplit(
    branchId: string,
    orderId: string,
    userId: string,
    dto: BillSplitDto,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: {
        items: { select: { id: true } },
        payments: { select: { id: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'OPEN') {
      throw new BadRequestException('Only an open order can be split');
    }
    if (order.payments.length > 0) {
      throw new ConflictException(
        'Es gibt bereits Zahlungen — Split kann nicht mehr geändert werden',
      );
    }
    // Every item id in the body must belong to this order — an arbitrary id
    // from another order would otherwise be silently accepted and point the
    // group at a line it does not own.
    const ownedItemIds = new Set(order.items.map((i) => i.id));
    const assignedItemIds = new Set<string>();
    for (const group of dto.groups) {
      for (const itemId of group.itemIds) {
        if (!ownedItemIds.has(itemId)) {
          throw new BadRequestException(
            'A split group refers to an item that is not on this order',
          );
        }
        // billSplitSchema already guarantees uniqueness; re-check under the
        // write so a bug in a future caller cannot double-bill a line.
        if (assignedItemIds.has(itemId)) {
          throw new BadRequestException(
            'An item can only be in one split group',
          );
        }
        assignedItemIds.add(itemId);
      }
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      // Serialise concurrent split saves of this order (a double-tapped Save).
      // SAME namespace as checkout(): the replace-all below deletes and
      // recreates every BillSplitGroup row, so it must be mutually exclusive
      // with a checkout settling against a group it is holding. Two separate
      // lock namespaces (`split:` vs `checkout:`) did not exclude each other —
      // a checkout's group validation ran before its lock, and the payment
      // could land on a group deleted right under it, with isSplitOrderSettledTx
      // then seeing 0 groups and the same items remaining chargeable.
      //
      // Blocking form on purpose, unlike checkout(): a double-tapped Save must
      // end with the split saved once, not with an error on the second tap. A
      // split save is cheap and short, so the waiter cannot starve the pool the
      // way a queue of full checkouts could.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'checkout:' + orderId}))`;

      // Re-check under the lock: a payment that slipped in between the read
      // above and here makes the split uneditable.
      const lockedNow = await tx.payment.count({ where: { orderId } });
      if (lockedNow > 0) {
        throw new ConflictException(
          'Es gibt bereits Zahlungen — Split kann nicht mehr geändert werden',
        );
      }

      // Replace-all. `onDelete: SetNull` on OrderItem.splitGroupId clears the
      // old assignments as the groups go, so no line is left pointing at a
      // group that no longer exists.
      await tx.billSplitGroup.deleteMany({ where: { orderId } });

      const created = await Promise.all(
        dto.groups.map((g) =>
          tx.billSplitGroup.create({
            data: {
              orderId,
              label: g.label,
              note: g.note ?? null,
            },
          }),
        ),
      );

      // Assign each created group's lines. Groups and dto.groups share an
      // index; each created group was made from exactly one input group.
      for (let i = 0; i < created.length; i++) {
        const itemIds = dto.groups[i].itemIds;
        if (itemIds.length === 0) continue;
        await tx.orderItem.updateMany({
          where: { id: { in: itemIds }, orderId },
          data: { splitGroupId: created[i].id },
        });
      }
      // Any line the body did not mention is unassigned (master). The
      // deleteMany above already set every line's splitGroupId to null (via
      // onDelete: SetNull), so that is the state the unmentioned lines are in.
      // Verify it instead of trusting it, so a change to that cascade surfaces
      // here as an error rather than as a stale assignment.
      const stillAssigned = await tx.orderItem.count({
        where: { orderId, splitGroupId: { not: null } },
      });
      if (stillAssigned !== assignedItemIds.size) {
        throw new Error(
          `Split save left ${stillAssigned} assigned lines, expected ${assignedItemIds.size}`,
        );
      }

      return created.length;
    });

    await this.audit.record({
      userId,
      action: 'order.split_saved',
      entity: 'Order',
      entityId: orderId,
      metadata: { branchId, groups: saved },
    });

    // The figures the screen should show now.
    return this.getOrderSplit(branchId, orderId);
  }

  // Receipt data plus the numbers to print for it. A paid order prints what
  // was stored; an open one prints the bill as previewed, marked provisional,
  // so the paper always matches what Complete Payment will charge.
  async getBillForPrint(
    branchId: string,
    orderId: string,
    adj: BillPreviewDto,
  ) {
    const [order, view] = await Promise.all([
      this.getReceiptData(branchId, orderId),
      this.previewBill(branchId, orderId, adj),
    ]);
    const open = order.status !== 'PAID';
    return {
      order,
      overrides: {
        subtotal: view.subtotal,
        discountAmount: view.discountAmount,
        discountPercent: view.discountPercent,
        taxAmount: view.taxAmount,
        tipAmount: view.tipAmount,
        loyaltyPointsRedeemed: view.loyaltyPointsRedeemed,
        loyaltyDiscountAmount: view.loyaltyDiscountAmount,
        totalAmount: view.totalDue,
        amountPaid: view.amountPaid,
        balanceDue: view.balanceDue,
        isProvisional: open,
      },
    };
  }

  async recordBillPrinted(
    branchId: string,
    orderId: string,
    userId: string,
    channel: 'PRINT' | 'QR_SHARE' = 'PRINT',
  ) {
    await this.audit.record({
      userId,
      action: 'order.bill_printed',
      entity: 'Order',
      entityId: orderId,
      metadata: { branchId, channel },
    });
  }

  async checkout(
    branchId: string,
    orderId: string,
    userId: string,
    dto: CheckoutDto,
    mayExceedDiscountCap = false,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
      include: { items: true, customer: true, payments: true },
    });
    if (!order) throw new NotFoundException('Order not found');

    // A retry of an attempt that already went through gets that result back.
    // BSI-BUGHUNT-2026-12-19 (Medium): a reused requestId with a DIFFERENT
    // amount is not a replay — answer 409 instead of silently returning the
    // old result while nothing was written for the new money.
    if (dto.requestId) {
      const replayRows = order.payments.filter(
        (p) => p.clientRequestId === dto.requestId,
      );
      if (replayRows.length > 0) {
        const replayTotal = replayRows.reduce(
          (a, p) => a + Number(p.amount),
          0,
        );
        const attemptedTotal = dto.payments.reduce(
          (a, p) => a + Number(p.amount),
          0,
        );
        if (Math.abs(replayTotal - attemptedTotal) > 0.005) {
          throw new ConflictException(
            'That request id was already used for a different amount.',
          );
        }
        return this.checkoutResult(branchId, orderId, dto.splitGroupId);
      }
    }
    if (order.status !== 'OPEN') {
      throw new BadRequestException('Order is not open for checkout');
    }
    // Accepting is a separate decision from paying: an incoming order nobody
    // has accepted yet cannot be settled.
    if (order.acceptance === 'PENDING') {
      throw new ConflictException(
        'This order has not been accepted yet - accept it before taking payment',
      );
    }

    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      include: { restaurant: true },
    });
    const loyaltyEarnPerCurrency = branch.restaurant.loyaltyEarnPerCurrency;

    // A customer can be attached at billing time instead of when the order
    // was opened — walk-ins don't need a name up front, staff can add one
    // once the guest is ready to pay. Falls back to whatever was already on
    // the order (e.g. attached via QR order or set at cart time).
    let effectiveCustomerId = order.customerId;
    if (!effectiveCustomerId && dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, branchId },
      });
      if (!customer) throw new BadRequestException('Customer not found');
      effectiveCustomerId = customer.id;
    }

    const { bill, locked, paid, auto, pointsToRedeem } = await this.resolveBill(
      branchId,
      order,
      dto,
      effectiveCustomerId,
    );
    const balance = round2(bill.totalDue - paid);

    // A group payment settles one split group's pro-rata share, not the whole
    // order. Validate the group here (before the transaction) and let the
    // transaction re-derive the group's balance from the figures that are
    // actually stored when the lock is held — see splitGroupPayment below.
    if (dto.splitGroupId) {
      const group = await this.prisma.billSplitGroup.findFirst({
        where: { id: dto.splitGroupId, orderId },
        select: { id: true, label: true },
      });
      if (!group) {
        throw new BadRequestException(
          'This split group does not belong to the order',
        );
      }
    }
    const entry = manualDiscountEntry(
      dto.discountPercent ?? 0,
      dto.discountFlat ?? 0,
    );
    // Only the first payment fixes the discount; later part-payments reuse it.
    if (!locked) {
      assertManualDiscountAllowed({
        subtotal: bill.subtotal,
        discountPercent: dto.discountPercent,
        discountFlat: dto.discountFlat,
        maxPercent: Number(branch.restaurant.maxManualDiscountPercent),
        requireReason: branch.restaurant.requireDiscountReason,
        reason: dto.discountReason,
        mayExceedCap: mayExceedDiscountCap,
      });
    }

    // The POS must charge what it showed. A screen that says "€21.39" and a
    // payment of €10.69 is either a part payment the cashier typed, or a bug —
    // and a bug must never be booked silently as a part payment.
    assertEnteredAmountMatches(dto.amountToPay, dto.payments);

    let stockSkipped: { menuItemId: string; name: string; reason: string }[] =
      [];
    let settlement!: ReturnType<typeof settlePayments>;
    try {
      await this.prisma.$transaction(async (tx) => {
        // Serialise concurrent checkouts of this order. The PAID update's
        // `status: 'OPEN'` guard protects the settling path on its own, but two
        // simultaneous PARTIAL payments would both read `locked === false` and
        // both apply lockedFigures and redeem coupon/loyalty/gift-card.
        //
        // TRY-lock, not the blocking pg_advisory_xact_lock: a waiter blocked
        // inside its transaction still holds a pool connection, so a burst of
        // duplicate submits (double-taps, a retry storm) parks every waiter on
        // a connection and the pool dies with P2024 before any of them sees the
        // winner's result. Failing fast with 409 costs one round-trip and the
        // client re-reads the order — same outcome the waiter wanted.
        const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext(${'checkout:' + orderId})) AS locked
        `;
        if (!lock?.locked) {
          throw new ConflictException(
            'This order is being checked out by another request right now. Reload the order to see its current state.',
          );
        }

        // `locked` above was computed from the pre-transaction read; under the
        // lock this count is authoritative. If another partial payment slipped
        // in meanwhile, the bill is already fixed: reuse its stored figures and
        // only record the new payment against the current balance.
        const reread = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          select: {
            _count: { select: { payments: true } },
            totalAmount: true,
            loyaltyPointsRedeemed: true,
            loyaltyDiscountAmount: true,
            payments: { select: { amount: true } },
          },
        });
        const lockedNow = locked || reread._count.payments > 0;
        // When the bill is already fixed (whichever round), the settlement
        // balance comes from the payments stored NOW, never from the
        // pre-transaction read the caller worked from. Second and later
        // partial-payment rounds used to keep the stale `balance` here and
        // could close the order PAID having collected more than the bill.
        const storedBalance = lockedNow
          ? round2(
              Number(reread.totalAmount) -
                round2(
                  reread.payments.reduce((s, p) => s + Number(p.amount), 0),
                ),
            )
          : balance;
        // A group payment always settles against the GROUP's balance, never the
        // whole bill. That balance is not known from the outer read under the
        // lock, so it is computed from the stored order figures below and
        // replaces `balance` for the settlement call. Only the non-group paths
        // use the bill-level balance.
        let settleBalance = balance;
        if (dto.splitGroupId) {
          settleBalance = await this.splitGroupBalanceTx(tx, {
            orderId,
            splitGroupId: dto.splitGroupId,
          });
        }
        // A group payment: settle the entered money against the GROUP's
        // balance. `allowPartial` is forced on — a group is naturally a part
        // of the bill, and its own full balance need not be the whole order.
        // Gift cards are not supported per group (no way to attribute a
        // single card debit to one group across the order's ledger cleanly);
        // the master/unsplit path keeps them.
        if (dto.splitGroupId) {
          settlement = settlePayments({
            balance: settleBalance,
            payments: dto.payments,
            giftCardApplied: 0,
            allowPartial: true,
          });
        }

        let actualPointsRedeemed = order.loyaltyPointsRedeemed;
        let loyaltyDiscountAmount = Number(order.loyaltyDiscountAmount);

        if (!lockedNow) {
          loyaltyDiscountAmount = 0;
          actualPointsRedeemed = 0;
          if (auto.couponId) {
            await this.marketing.redeemCoupon(tx, auto.couponId);
          }
          if (pointsToRedeem > 0 && effectiveCustomerId) {
            const customer = await tx.customer.findUniqueOrThrow({
              where: { id: effectiveCustomerId },
            });
            if (customer.loyaltyPoints < pointsToRedeem) {
              throw new BadRequestException(
                `Customer only has ${customer.loyaltyPoints} loyalty points available`,
              );
            }
            actualPointsRedeemed = pointsToRedeem;
            loyaltyDiscountAmount = bill.loyaltyDiscountAmount;
            // Guarded atomic decrement, not a read-then-write `set`: two
            // concurrent checkouts redeeming points for the same customer
            // could otherwise both read the same stale balance and one
            // redemption would be silently lost. The `loyaltyPoints: { gte }`
            // guard only lets the update through if the balance is still
            // sufficient at update time.
            const redeemResult = await tx.customer.updateMany({
              where: {
                id: effectiveCustomerId,
                loyaltyPoints: { gte: pointsToRedeem },
              },
              data: { loyaltyPoints: { decrement: pointsToRedeem } },
            });
            if (redeemResult.count === 0) {
              throw new BadRequestException(
                'Customer loyalty balance changed — please retry checkout',
              );
            }
            await this.referrals.recordOrderPoints(tx, {
              branchId,
              customerId: effectiveCustomerId,
              orderId,
              earned: 0,
              redeemed: pointsToRedeem,
            });
          }
        }

        const manualTotal = round2(
          dto.payments.reduce((sum, p) => sum + p.amount, 0),
        );
        let giftCardApplied = 0;
        // Only the checkout that fixes the bill may redeem a gift card — and
        // only against the balance it computed. A late-comer against an
        // already-fixed bill settles against the stored balance instead.
        // `!dto.splitGroupId`: a group pays cash/card/UPI for its own share;
        // gift cards stay on the master/unsplit path (see the note above).
        if (dto.giftCardCode && !lockedNow && !dto.splitGroupId) {
          const remainingAfterManual = round2(balance - manualTotal);
          if (remainingAfterManual > 0) {
            const result = await this.giftCards.debit(
              tx,
              branchId,
              dto.giftCardCode,
              remainingAfterManual,
            );
            giftCardApplied = result.amountApplied;
            await tx.giftCardRedemption.create({
              data: {
                giftCardId: result.giftCardId,
                orderId,
                amount: giftCardApplied,
              },
            });
          }
        }

        if (!dto.splitGroupId) {
          settlement = lockedNow
            ? // The bill is already fixed by an earlier payment: settle against
              // the stored balance. A card payment above it is rejected here.
              settlePayments({
                balance: storedBalance,
                payments: dto.payments,
                giftCardApplied: 0,
                allowPartial: dto.allowPartial,
              })
            : settlePayments({
                balance,
                payments: dto.payments,
                giftCardApplied,
                allowPartial: dto.allowPartial,
              });
        }

        const paymentRows = settlement.payments.map((p, i) => ({
          method: p.method as never,
          amount: p.amount,
          tendered: p.tendered,
          changeGiven: p.changeGiven,
          reference: p.reference,
          createdById: userId,
          clientRequestId: i === 0 ? (dto.requestId ?? null) : null,
          // Greek interconnected-terminal data (provider signature + AADE
          // transaction id), stored JSON so the myDATA submit can copy it
          // into ftPayItemCaseData. Absent on cash and older clients.
          aadeSignatureData: p.aadeSignatureData
            ? JSON.stringify(p.aadeSignatureData)
            : null,
          // Which guest's share this money settled (null on an unsplit bill).
          splitGroupId: dto.splitGroupId ?? null,
          // Which equal N-share arrangement this payment belonged to (null
          // outside the "Split between N" flow). A saved split group and an
          // equal share are mutually exclusive; never tag both. Only the FIRST
          // row is tagged: one checkout pays one share even when the guest
          // hands over two tenders, and the count of tagged rows is what
          // prices the next guest's intent.
          equalShareCount:
            dto.splitGroupId || i > 0 ? null : (dto.equalShareCount ?? null),
        }));
        if (giftCardApplied > 0) {
          paymentRows.push({
            method: 'GIFT_CARD' as never,
            amount: giftCardApplied,
            tendered: null,
            changeGiven: null,
            reference: dto.giftCardCode,
            // A gift card is debited in-system; there is no terminal and
            // therefore no provider signature for it.
            aadeSignatureData: null,
            createdById: userId,
            clientRequestId:
              paymentRows.length === 0 ? (dto.requestId ?? null) : null,
            // Gift cards are only debited on the unsplit path, so this row is
            // never part of a group payment; keep it on the master.
            splitGroupId: null,
            equalShareCount: null,
          });
        }

        // The bill's figures are fixed by the first payment, whether or not
        // it settles the bill. lockedNow (re-checked under the advisory lock)
        // is authoritative: a payment that slipped in between the outer read
        // and this transaction makes the bill already fixed.
        const lockedFigures = lockedNow
          ? {}
          : {
              ...(effectiveCustomerId && !order.customerId
                ? { customerId: effectiveCustomerId }
                : {}),
              discountAmount: bill.discountAmount,
              discountType: entry?.type ?? null,
              discountValue: entry?.value ?? null,
              discountReason: entry
                ? (dto.discountReason?.trim() ?? null)
                : null,
              taxAmount: bill.taxAmount,
              couponCode: auto.couponCode ?? null,
              promotionName: auto.promotionName ?? null,
              loyaltyPointsRedeemed: actualPointsRedeemed,
              loyaltyDiscountAmount,
              tipAmount: bill.tipAmount,
              totalAmount: bill.totalDue,
            };

        // Whether THIS checkout closes the order. For an unsplit bill that is
        // the settlement itself; for a group payment it is the settlement of
        // the group PLUS every other group already paid and nothing left
        // unassigned. The group's own money is written first (below or in the
        // partial branch), then the order-level closing condition is evaluated
        // against the stored payments, so rounding cannot make the last group
        // close the bill one cent short.
        // For a split group the payment rows are written EXACTLY ONCE — either
        // here (group not the last to settle) or by the closing update below
        // (group closes the order). Writing them here and again at the close
        // would trip the (orderId, clientRequestId) unique key and roll the
        // whole transaction back.
        let splitPaymentAlreadyWritten = false;
        if (dto.splitGroupId) {
          // Persist this group's payment regardless: it is real money taken.
          // The figures are locked by this first/later payment exactly as in
          // the unsplit path (lockedNow is shared).
          await tx.order.update({
            where: { id: orderId, status: 'OPEN' },
            data: { ...lockedFigures, payments: { create: paymentRows } },
          });
          splitPaymentAlreadyWritten = true;
          const allSettled = await this.isSplitOrderSettledTx(tx, orderId);
          if (!allSettled) return;
          // Fall through: every group is paid, so close the order exactly like
          // a fully settled unsplit bill, with ONE fiscal document for the
          // whole order (see the note at the top of the split section).
        } else if (!settlement.fullyPaid) {
          await tx.order.update({
            where: { id: orderId, status: 'OPEN' },
            data: { ...lockedFigures, payments: { create: paymentRows } },
          });
          return;
        }

        // Stock moves exactly once, in this same transaction as the
        // OPEN->PAID update below (a losing concurrent checkout rolls its
        // deduction back). Shortages never block the sale; unmapped tracked
        // items are reported after commit instead of being skipped silently.
        const deduction = await this.inventory.deductForOrder(
          tx,
          branchId,
          userId,
          orderId,
          order.items.map((item) => ({
            menuItemId: item.menuItemId,
            quantity: item.quantity,
          })),
        );
        stockSkipped = deduction.skipped;

        await this.releaseTableIfIdle(tx, order.tableId, orderId);

        // Loyalty earn on net spend (excluding tip), only once the sale is
        // actually paid — an atomic increment (race-free by construction, no
        // read-then-write window) rather than a computed `set`.
        if (effectiveCustomerId) {
          const netSpend = round2(
            bill.subtotal - bill.discountAmount - loyaltyDiscountAmount,
          );
          const pointsEarned = Math.floor(netSpend / loyaltyEarnPerCurrency);
          if (pointsEarned > 0) {
            await tx.customer.update({
              where: { id: effectiveCustomerId },
              data: { loyaltyPoints: { increment: pointsEarned } },
            });
            await this.referrals.recordOrderPoints(tx, {
              branchId,
              customerId: effectiveCustomerId,
              orderId,
              earned: pointsEarned,
              redeemed: 0,
            });
          }
          // First paid purchase of a referred customer: pays both sides, once.
          await this.referrals.onOrderPaid(tx, {
            id: orderId,
            branchId,
            customerId: effectiveCustomerId,
            totalAmount: bill.totalDue,
            foodValue: bill.subtotal,
          });
        }

        // `status: 'OPEN'` in the where clause is the actual concurrency
        // guard: the initial status check above ran outside this
        // transaction, so two simultaneous checkout requests for the same
        // order could otherwise both pass it and both reach here, producing
        // two payment rows, a double inventory deduction and double loyalty
        // points. This update only succeeds if the row is still OPEN at
        // commit time; Prisma throws P2025 (caught below) for the loser, and
        // the whole transaction — including the gift card debit and loyalty
        // changes already applied above — rolls back with it.
        await tx.order.update({
          where: { id: orderId, status: 'OPEN' },
          data: {
            ...lockedFigures,
            status: 'PAID',
            billedAt: new Date(),
            // A group payment was already written above; only the unsplit path
            // (and a group that closes without having written yet) creates here.
            ...(splitPaymentAlreadyWritten
              ? {}
              : { payments: { create: paymentRows } }),
          },
        });
        // Spain VERI*FACTU: the sale's fiscal record is written in this same transaction, so a sale
        // is never paid without it (and a failure to produce it rolls the payment back).
        await this.verifactu.recordPaidOrder(tx, orderId);
        // Greece myDATA (AADE): same transaction, same guarantee. A no-op unless
        // myDATA is enabled for this deployment (see MyDataService.isEnabled).
        await this.mydata.recordPaidOrder(tx, orderId);
      }, CHECKOUT_TX_OPTS);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === 'P2025') {
          throw new ConflictException(
            'This order was already checked out by another request.',
          );
        }
        // P2028: this transaction ran past its timeout while queued on the
        // per-order lock. The winner's commit decided the outcome, so the
        // caller must re-read the order rather than see a bare 500.
        if (err.code === 'P2028') {
          throw new ConflictException(
            'This order is being checked out by another request right now. Reload the order to see its current state.',
          );
        }
        // Same requestId arrived twice at once: the second is a replay.
        if (err.code === 'P2002' && dto.requestId) {
          return this.checkoutResult(branchId, orderId, dto.splitGroupId);
        }
      }
      throw err;
    }

    const updated = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { payments: true, table: true },
    });

    if (stockSkipped.length > 0) {
      this.logger.warn(
        `Order ${updated.orderNumber}: no stock deducted for ${stockSkipped
          .map((s) => `${s.name} (${s.reason})`)
          .join(', ')}`,
      );
      await this.audit.record({
        userId,
        action: 'inventory.deduction_skipped',
        entity: 'Order',
        entityId: orderId,
        metadata: { orderNumber: updated.orderNumber, items: stockSkipped },
      });
    }

    // A group payment that does not close the order is its own audit action,
    // distinct from a plain part-payment: it names the group and the group's
    // balance, so the trail shows which guest's share was taken. When the last
    // group closes the order, the ordinary `order.paid` row is written instead.
    // The order's real state after this call. For a group payment this is
    // decided ONLY by whether the transaction closed the order (all groups
    // paid) — `settlement.fullyPaid` there means "this group's own share is
    // covered", which is a different question. On the unsplit path the two
    // coincide, so the fallback keeps that behaviour exact.
    const orderFullyPaid = dto.splitGroupId
      ? updated.status === 'PAID'
      : settlement.fullyPaid || updated.status === 'PAID';

    const splitLabel = dto.splitGroupId
      ? ((
          await this.prisma.billSplitGroup.findUnique({
            where: { id: dto.splitGroupId },
            select: { label: true },
          })
        )?.label ?? null)
      : null;
    await this.audit.record({
      userId,
      action: orderFullyPaid
        ? 'order.paid'
        : dto.splitGroupId
          ? 'order.group_partial_payment_recorded'
          : 'order.partial_payment_recorded',
      entity: 'Order',
      entityId: orderId,
      metadata: {
        orderNumber: updated.orderNumber,
        amountDue: bill.totalDue,
        paidNow: settlement.paidNow,
        balanceAfter: settlement.balanceAfter,
        changeDue: settlement.changeDue,
        methods: settlement.payments.map((p) => `${p.method}:${p.amount}`),
        ...(dto.splitGroupId
          ? {
              splitGroupId: dto.splitGroupId,
              label: splitLabel,
              // The group's remaining balance after this payment, not the
              // order's — that is what the cashier sees for "Gruppe X".
              groupBalanceAfter: settlement.balanceAfter,
            }
          : {}),
      },
    });

    const orderBalanceAfter = round2(
      Math.max(
        Number(updated.totalAmount) -
          updated.payments.reduce((sum, p) => sum + Number(p.amount), 0),
        0,
      ),
    );
    this.realtime.emitToBranch(branchId, 'order.updated', {
      id: updated.id,
      ...(orderFullyPaid
        ? { status: 'PAID' }
        : {
            balanceDue: orderBalanceAfter,
            // The cashier's screen also needs the group's own remaining
            // balance, which can differ from the order's.
            ...(dto.splitGroupId
              ? {
                  splitGroupId: dto.splitGroupId,
                  splitBalanceAfter: settlement.balanceAfter,
                }
              : {}),
          }),
    });
    if (orderFullyPaid) {
      if (order.tableId) {
        this.realtime.emitToBranch(branchId, 'table.updated', {
          id: order.tableId,
        });
      }
      void this.webhooks.emitForBranch(branchId, 'order.paid', {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        type: updated.type,
        total: Number(updated.totalAmount),
        tip: Number(updated.tipAmount),
        discount: Number(updated.discountAmount),
        couponCode: updated.couponCode,
        payments: updated.payments.map((p) => ({
          method: p.method,
          amount: Number(p.amount),
        })),
      });
    }
    return {
      ...updated,
      settlement: {
        // For a group payment these are the ORDER's totals after the payment
        // (so a guest closing the last group sees the order settle), with the
        // group's own remaining balance alongside them.
        amountDue: bill.totalDue,
        amountPaid: round2(
          updated.payments.reduce((sum, p) => sum + Number(p.amount), 0),
        ),
        balanceDue: orderBalanceAfter,
        changeDue: settlement.changeDue,
        fullyPaid: orderFullyPaid,
        ...(dto.splitGroupId
          ? {
              splitGroupId: dto.splitGroupId,
              splitBalanceAfter: settlement.balanceAfter,
            }
          : {}),
      },
    };
  }

  /**
   * A split group's balance, computed from the order figures as stored inside
   * the current transaction. This is the amount a group payment settles
   * against — never the whole-bill balance. It reuses the same formula as
   * getOrderSplit (splitBillShares) so what the screen showed the cashier and
   * what the checkout charges come from one place.
   *
   * `payments` here includes the ones already recorded for other groups; only
   * this group's own payments are subtracted from its share, so a group never
   * benefits from another guest's payment.
   */
  private async splitGroupBalanceTx(
    tx: Prisma.TransactionClient,
    args: { orderId: string; splitGroupId: string },
  ): Promise<number> {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: args.orderId },
      select: {
        subtotal: true,
        discountAmount: true,
        tipAmount: true,
        deliveryFee: true,
        loyaltyDiscountAmount: true,
        totalAmount: true,
        items: { select: { lineTotal: true, splitGroupId: true } },
        payments: { select: { amount: true, splitGroupId: true } },
        splitGroups: { select: { id: true, label: true } },
      },
    });
    if (!order.splitGroups.some((g) => g.id === args.splitGroupId)) {
      throw new BadRequestException(
        'This split group does not belong to the order',
      );
    }

    // This helper used to re-derive the group's share with a raw pro-rata
    // formula of its own. That drifted from splitBillShares (which hands the
    // rounding remainder to the last group), so the screen could show 10.69
    // while the checkout charged against 10.68. One formula only: build the
    // same share list getOrderSplit shows and take this group's balance from
    // it. Also only THIS group's own payments reduce its balance — one
    // guest's payment never shortens another's share.
    const lineSumByGroup = new Map<string, number>();
    for (const item of order.items) {
      if (!item.splitGroupId) continue;
      lineSumByGroup.set(
        item.splitGroupId,
        (lineSumByGroup.get(item.splitGroupId) ?? 0) + Number(item.lineTotal),
      );
    }
    const paidByGroup: Record<string, number> = {};
    for (const p of order.payments) {
      if (!p.splitGroupId) continue;
      paidByGroup[p.splitGroupId] = round2(
        (paidByGroup[p.splitGroupId] ?? 0) + Number(p.amount),
      );
    }

    // The order's total from stored figures: once the first payment fixed the
    // bill, totalAmount is authoritative; before that, derive it exactly as
    // computeBill would (subtotal - discount - loyalty + tip + delivery).
    const totalDue =
      order.payments.length > 0
        ? Number(order.totalAmount)
        : round2(
            Number(order.subtotal) -
              Number(order.discountAmount) -
              Number(order.loyaltyDiscountAmount),
          ) +
          Number(order.tipAmount) +
          Number(order.deliveryFee);

    const shares = splitBillShares({
      groups: order.splitGroups.map((g) => ({
        id: g.id,
        label: g.label,
        lineSum: lineSumByGroup.get(g.id) ?? 0,
      })),
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      tipAmount: Number(order.tipAmount),
      totalDue,
      amountPaidByGroup: paidByGroup,
    });
    const own = shares.find((sh) => sh.id === args.splitGroupId);
    return round2(Math.max(own?.balance ?? 0, 0));
  }

  /**
   * Whether the whole order is settled across its split groups: at least one
   * group, no unassigned lines, and every group's stored payments cover its
   * pro-rata share of the order total. Evaluated from stored payments only.
   */
  private async isSplitOrderSettledTx(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<boolean> {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        subtotal: true,
        discountAmount: true,
        tipAmount: true,
        deliveryFee: true,
        loyaltyDiscountAmount: true,
        totalAmount: true,
        items: { select: { lineTotal: true, splitGroupId: true } },
        payments: { select: { amount: true, splitGroupId: true } },
        splitGroups: { select: { id: true, label: true } },
      },
    });
    if (order.splitGroups.length === 0) return false;
    const unassignedItemCount = order.items.filter(
      (i) => !i.splitGroupId,
    ).length;

    const lineSumByGroup = new Map<string, number>();
    for (const item of order.items) {
      if (!item.splitGroupId) continue;
      lineSumByGroup.set(
        item.splitGroupId,
        (lineSumByGroup.get(item.splitGroupId) ?? 0) + Number(item.lineTotal),
      );
    }
    const paidByGroup: Record<string, number> = {};
    for (const p of order.payments) {
      if (!p.splitGroupId) continue;
      paidByGroup[p.splitGroupId] = round2(
        (paidByGroup[p.splitGroupId] ?? 0) + Number(p.amount),
      );
    }
    // Use the stored total once payments fixed the bill — the same rule
    // getOrderSplit and splitGroupBalanceTx follow. Recomputing the total from
    // the raw fields here meant the closing check could disagree with the
    // amounts actually charged (locked figures win), leaving the order open
    // forever or closing it with a group still owed.
    const totalDue =
      order.payments.length > 0
        ? Number(order.totalAmount)
        : round2(
            Number(order.subtotal) -
              Number(order.discountAmount) -
              Number(order.loyaltyDiscountAmount),
          ) +
          Number(order.tipAmount) +
          Number(order.deliveryFee);
    const shares = splitBillShares({
      groups: order.splitGroups.map((g) => ({
        id: g.id,
        label: g.label,
        lineSum: lineSumByGroup.get(g.id) ?? 0,
      })),
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      tipAmount: Number(order.tipAmount),
      totalDue,
      amountPaidByGroup: paidByGroup,
    });
    return isSplitBillSettled({ shares, unassignedItemCount });
  }

  // Current settlement state of an order, for answering a replayed request.
  //
  // When the replay belongs to a group payment, its answer is shaped like the
  // first one: the ORDER's settled state plus that group's own remaining
  // balance. Without this, a retried group payment would be told the whole
  // order was "not fully paid" even after it closed, or vice versa.
  private async checkoutResult(
    branchId: string,
    orderId: string,
    splitGroupId?: string,
  ) {
    const updated = await this.prisma.order.findFirstOrThrow({
      where: { id: orderId, branchId },
      include: { payments: true, table: true },
    });
    if (splitGroupId) {
      const groupPayments = updated.payments
        .filter((p) => p.splitGroupId === splitGroupId)
        .reduce((sum, p) => sum + Number(p.amount), 0);
      const orderBalance = round2(
        Math.max(
          Number(updated.totalAmount) -
            updated.payments.reduce((sum, p) => sum + Number(p.amount), 0),
          0,
        ),
      );
      // The group's own share minus its payments; the group's share is not
      // stored, so a replay reports what is still unaccounted for on the
      // order, capped by the group's slice of it (its line total).
      const groupLineSum = await this.prisma.orderItem
        .aggregate({
          where: { orderId, splitGroupId },
          _sum: { lineTotal: true },
        })
        .then((r) => Number(r._sum.lineTotal ?? 0));
      const groupBalance = round2(
        Math.max(Math.min(groupLineSum - groupPayments, orderBalance), 0),
      );
      return {
        ...updated,
        settlement: {
          amountDue: Number(updated.totalAmount),
          amountPaid: round2(
            updated.payments.reduce((sum, p) => sum + Number(p.amount), 0),
          ),
          balanceDue: orderBalance,
          changeDue: round2(
            updated.payments.reduce(
              (sum, p) => sum + Number(p.changeGiven ?? 0),
              0,
            ),
          ),
          fullyPaid: updated.status === 'PAID',
          splitGroupId,
          splitBalanceAfter: groupBalance,
        },
      };
    }
    const amountPaid = round2(
      updated.payments.reduce((sum, p) => sum + Number(p.amount), 0),
    );
    const total = Number(updated.totalAmount);
    return {
      ...updated,
      settlement: {
        amountDue: total,
        amountPaid,
        balanceDue:
          updated.status === 'PAID'
            ? 0
            : Math.max(round2(total - amountPaid), 0),
        changeDue: round2(
          updated.payments.reduce(
            (sum, p) => sum + Number(p.changeGiven ?? 0),
            0,
          ),
        ),
        fullyPaid: updated.status === 'PAID',
      },
    };
  }

  /**
   * Points earned and redeemed on an order follow the money. A full refund
   * returns every point; a partial refund returns the proportion that was
   * refunded. Reversals are prorated against the *cumulative* refunded amount
   * in integer cents, so several partial refunds cannot each round up to more
   * than the original earn. Each ledger row is keyed by refund id so a replay
   * is a no-op, and an uncollectable reversal is recorded as pending instead of
   * failing the monetary refund (the points may already have been spent).
   */
  private async reverseRefundPoints(
    tx: Prisma.TransactionClient,
    a: {
      branchId: string;
      orderId: string;
      customerId: string | null;
      refundId: string;
      refundAmount: number;
      totalAmount: number;
      alreadyRefunded: number;
      pointsRedeemed: number;
    },
  ) {
    const [earn, redeem, prior] = await Promise.all([
      tx.pointsLedger.findUnique({
        where: { idempotencyKey: `earn:${a.orderId}` },
      }),
      tx.pointsLedger.findUnique({
        where: { idempotencyKey: `redeem:${a.orderId}` },
      }),
      tx.pointsLedger.findMany({
        where: {
          orderId: a.orderId,
          reason: {
            in: [
              'REFUND_EARN_REVERSAL',
              'REFUND_EARN_REVERSAL_PENDING',
              'REFUND_REDEEM_RESTORATION',
            ],
          },
        },
        select: { reason: true, delta: true },
      }),
    ]);
    const earned = Math.max(earn?.delta ?? 0, 0);
    const redeemed = Math.max(a.pointsRedeemed, -(redeem?.delta ?? 0));
    if (!earned && !redeemed) return;
    // Use the customer recorded on the original ledger rows: updateOrder can
    // change the order's customer between validation and a later refund.
    const earnCustomer = earn?.customerId ?? a.customerId;
    const redeemCustomer = redeem?.customerId ?? a.customerId;
    if (!earnCustomer && !redeemCustomer) return;

    const priorReversedEarn = prior
      .filter((r) =>
        ['REFUND_EARN_REVERSAL', 'REFUND_EARN_REVERSAL_PENDING'].includes(
          r.reason,
        ),
      )
      .reduce((n, r) => n - r.delta, 0);
    const priorRestoredRedeem = prior
      .filter((r) => r.reason === 'REFUND_REDEEM_RESTORATION')
      .reduce((n, r) => n + r.delta, 0);
    const totalCents = Math.round(a.totalAmount * 100);
    const refundedCents = Math.round(
      (a.alreadyRefunded + a.refundAmount) * 100,
    );
    const share = totalCents <= 0 ? 1 : Math.min(1, refundedCents / totalCents);
    const reverseEarn = Math.max(
      0,
      Math.floor(earned * share) - priorReversedEarn,
    );
    const restoreRedeem = Math.max(
      0,
      Math.floor(redeemed * share) - priorRestoredRedeem,
    );
    if (!reverseEarn && !restoreRedeem) return;

    const balances = new Map<string, number>();
    const balanceFor = async (id: string) => {
      if (!balances.has(id)) {
        const c = await tx.customer.findUnique({
          where: { id },
          select: { loyaltyPoints: true },
        });
        balances.set(id, c ? Number(c.loyaltyPoints) : NaN);
      }
      return balances.get(id) as number;
    };
    const credit = async (id: string | null, amount: number) => {
      if (!id || amount <= 0) return;
      const bal = await balanceFor(id);
      if (Number.isNaN(bal)) return;
      await tx.customer.update({
        where: { id },
        data: { loyaltyPoints: { increment: amount } },
      });
      balances.set(id, bal + amount);
    };
    const debit = async (id: string | null, amount: number) => {
      if (!id || amount <= 0) return 0;
      const bal = await balanceFor(id);
      if (Number.isNaN(bal)) return 0;
      const taken = Math.min(amount, Math.max(0, bal));
      if (taken > 0) {
        await tx.customer.update({
          where: { id },
          data: { loyaltyPoints: { decrement: taken } },
        });
        balances.set(id, bal - taken);
      }
      return taken;
    };

    // Credit restored points first: if the same customer earned and redeemed
    // on this order, the restoration can cover the earn reversal.
    await credit(redeemCustomer, restoreRedeem);
    const collected = await debit(earnCustomer, reverseEarn);
    const shortfall = reverseEarn - collected;

    const rows: Prisma.PointsLedgerCreateManyInput[] = [];
    if (collected > 0) {
      rows.push({
        branchId: a.branchId,
        customerId: earnCustomer as string,
        delta: -collected,
        reason: 'REFUND_EARN_REVERSAL',
        orderId: a.orderId,
        idempotencyKey: `refund:${a.refundId}:earn`,
      });
    }
    if (shortfall > 0) {
      // Records the debt without touching the balance or blocking the refund.
      rows.push({
        branchId: a.branchId,
        customerId: earnCustomer as string,
        delta: -shortfall,
        reason: 'REFUND_EARN_REVERSAL_PENDING',
        orderId: a.orderId,
        idempotencyKey: `refund:${a.refundId}:earn-pending`,
      });
    }
    if (restoreRedeem > 0) {
      rows.push({
        branchId: a.branchId,
        customerId: redeemCustomer as string,
        delta: restoreRedeem,
        reason: 'REFUND_REDEEM_RESTORATION',
        orderId: a.orderId,
        idempotencyKey: `refund:${a.refundId}:redeem`,
      });
    }
    if (rows.length) {
      await tx.pointsLedger.createMany({ data: rows, skipDuplicates: true });
    }
  }

  async refund(
    branchId: string,
    orderId: string,
    userId: string,
    dto: RefundDto,
    /** A phone's event id: stored on the refund, so the same refund sent twice is refused by the unique index. */
    clientRequestId?: string,
    /** Gateway reservation being finalized: excluded from the hold total and linked atomically below. */
    excludeReservationId?: string,
  ) {
    // The REST route validates this with a schema, but other callers (the MCP tools) reach this method directly:
    // a zero or negative "refund" would be stored as a ledger entry and raise what can still be refunded.
    if (!Number.isFinite(dto.amount) || dto.amount <= 0) {
      throw new BadRequestException('A refund must be more than zero');
    }
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branchId },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'PAID') {
      throw new BadRequestException('Only a paid order can be refunded');
    }
    // A closed month is frozen: the snapshot promised those figures, so money
    // may not leave after the lock — correction runs through the next month.
    // The month follows the bill's business date in the restaurant's own
    // calendar, resolved by the lock service.
    await this.monthlyLock.assertInstantOpen(
      branchId,
      order.billedAt ?? order.createdAt,
    );

    const refund = await this.prisma.$transaction(async (tx) => {
      // Row lock: bumping the order row here (rather than only reading it)
      // holds a Postgres row lock for the rest of this transaction, so a
      // second concurrent refund request on the same order blocks here
      // until the first commits — then its own re-read of `refunds` below
      // sees the first refund and correctly recomputes what's still
      // refundable. Without this, two simultaneous refund requests could
      // both read the same pre-refund `refundable` amount and together
      // refund more than the order was ever paid for.
      await tx.order.update({
        where: { id: orderId },
        data: { updatedAt: new Date() },
      });
      // F9 (BSI-BUGHUNT-2026-12-17): re-read the order and the collected
      // payments INSIDE the lock. Before, refundable used the pre-transaction
      // totalAmount and never counted payment rows, so a partial-payment
      // checkout committing right after our pre-read (or a paid-order
      // top-up path) could leave refunded + paid > collected. The bump above
      // serializes writers; reading here sees their committed state.
      const fresh = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { totalAmount: true },
      });
      const paid = await tx.payment.aggregate({
        where: { orderId },
        _sum: { amount: true },
      });
      const collected = round2(
        Math.min(Number(fresh.totalAmount), Number(paid._sum.amount ?? 0)),
      );
      const refunds = await tx.refund.findMany({ where: { orderId } });
      const alreadyRefunded = round2(
        refunds.reduce((sum, r) => sum + Number(r.amount), 0),
      );
      // A gateway refund reserves its amount before the provider is called.
      // Standalone cash/store-credit refunds must respect that hold too, or
      // both channels can pay out while the provider call is still in flight.
      // Rows already linked to a local Refund are recorded in `refunds` above,
      // so only unlinked reservations are counted here.
      const reservations = await tx.gatewayRefund.findMany({
        where: {
          orderId,
          refundId: null,
          status: { in: ['PENDING', 'SUCCEEDED', 'NEEDS_REVIEW'] },
          ...(excludeReservationId
            ? { id: { not: excludeReservationId } }
            : {}),
        },
        select: { amountMinor: true, currency: true },
      });
      const held = round2(
        reservations.reduce(
          (sum, r) => sum + fromMinor(r.amountMinor, r.currency),
          0,
        ),
      );
      const refundable = round2(collected - alreadyRefunded - held);
      if (dto.amount > refundable) {
        throw new BadRequestException(
          `Cannot refund ${dto.amount} — only ${refundable} remains refundable on this order`,
        );
      }

      const created = await tx.refund.create({
        data: {
          orderId,
          amount: dto.amount,
          reason: dto.reason,
          method: dto.method,
          createdById: userId,
          ...(clientRequestId ? { clientRequestId } : {}),
        },
      });
      if (excludeReservationId) {
        // Consume the gateway hold in this same transaction. If the link write
        // later failed outside it, the hold would be counted twice (local
        // Refund + still-unlinked gateway row) and block future refunds.
        await tx.gatewayRefund.update({
          where: { id: excludeReservationId },
          data: { refundId: created.id },
        });
      }
      await this.verifactu.recordRefund(tx, orderId, created.id, dto.amount);
      // Greece myDATA: same guarantee as the sale — money may not leave without
      // a fiscal record. A refund of a paid sale is a new document flagged
      // IsReturn/IsRefund; it references the original sale receipt.
      await this.mydata.recordRefund(
        tx,
        orderId,
        created.id,
        dto.amount,
        dto.method,
        dto.returnedItems,
      );
      await this.reverseRefundPoints(tx, {
        branchId,
        orderId,
        customerId: order.customerId,
        refundId: created.id,
        refundAmount: dto.amount,
        totalAmount: Number(order.totalAmount),
        alreadyRefunded,
        pointsRedeemed: order.loyaltyPointsRedeemed,
      });

      // Money-only refunds never touch stock. Stock comes back only for the
      // units the staff member says were physically returned, capped at what
      // was sold minus what earlier refunds already returned, as compensating
      // REVERSAL movements (the original consumption rows stay untouched).
      if (dto.returnedItems?.length) {
        const items = await tx.orderItem.findMany({
          where: { orderId },
          include: { stockReturns: true },
        });
        const byId = new Map(items.map((i) => [i.id, i]));
        const lines: { menuItemId: string; quantity: number }[] = [];
        for (const ret of dto.returnedItems) {
          const item = byId.get(ret.orderItemId);
          if (!item) {
            throw new BadRequestException(
              'Returned item does not belong to this order',
            );
          }
          const alreadyReturned = item.stockReturns.reduce(
            (sum, r) => sum + r.quantity,
            0,
          );
          if (ret.quantity > item.quantity - alreadyReturned) {
            throw new BadRequestException(
              `Cannot return ${ret.quantity} x ${item.nameSnapshot} — only ${item.quantity - alreadyReturned} left to return`,
            );
          }
          await tx.orderItemStockReturn.create({
            data: {
              orderItemId: item.id,
              refundId: created.id,
              quantity: ret.quantity,
            },
          });
          item.stockReturns.push({ quantity: ret.quantity } as never);
          lines.push({ menuItemId: item.menuItemId, quantity: ret.quantity });
        }
        await this.inventory.restoreForReturn(
          tx,
          branchId,
          userId,
          orderId,
          lines,
        );
      }

      if (dto.method === 'STORE_CREDIT' && order.customerId) {
        // Atomic increment, not read-then-write: two concurrent
        // STORE_CREDIT refunds for the same customer (from different
        // orders) could otherwise both read the same stale walletBalance
        // and one credit would be silently lost.
        await tx.customer.update({
          where: { id: order.customerId },
          data: { walletBalance: { increment: dto.amount } },
        });
      }

      return created;
    });

    this.realtime.emitToBranch(branchId, 'order.updated', { id: orderId });

    await this.audit.record({
      userId,
      action: 'order.refunded',
      entity: 'Order',
      entityId: orderId,
      metadata: {
        orderNumber: order.orderNumber,
        amount: dto.amount,
        method: dto.method,
        reason: dto.reason,
      },
    });

    return refund;
  }

  async mergeOrders(
    branchId: string,
    targetOrderId: string,
    sourceOrderId: string,
  ) {
    if (targetOrderId === sourceOrderId) {
      throw new BadRequestException('Cannot merge an order into itself');
    }
    const [target, source] = await Promise.all([
      this.prisma.order.findFirst({
        where: { id: targetOrderId, branchId },
        include: { payments: { select: { id: true } } },
      }),
      this.prisma.order.findFirst({
        where: { id: sourceOrderId, branchId },
        include: { payments: { select: { id: true } } },
      }),
    ]);
    if (!target || !source) throw new NotFoundException('Order not found');
    if (target.status !== 'OPEN' || source.status !== 'OPEN') {
      throw new BadRequestException('Both orders must be open to merge');
    }
    this.assertNoPayments(target);
    this.assertNoPayments(source);

    const updated = await this.prisma.$transaction(async (tx) => {
      // The OPEN check above ran outside the transaction; a concurrent checkout
      // could have paid one of them since. Re-assert with a CAS-style update so
      // items never move into/out of a bill that is no longer editable.
      for (const oid of [targetOrderId, sourceOrderId]) {
        const stillOpen = await tx.order.updateMany({
          where: { id: oid, status: 'OPEN' },
          data: { updatedAt: new Date() },
        });
        if (stillOpen.count === 0) {
          throw new ConflictException(
            'One of these orders was just paid or changed - refresh and try again',
          );
        }
      }
      await tx.orderItem.updateMany({
        where: { orderId: sourceOrderId },
        data: { orderId: targetOrderId },
      });
      await tx.kot.updateMany({
        where: { orderId: sourceOrderId },
        data: { orderId: targetOrderId },
      });

      const items = await tx.orderItem.findMany({
        where: { orderId: targetOrderId },
      });
      const lines = items.map((item) =>
        priceLine({
          quantity: item.quantity,
          unitPriceInclusive: Number(item.lineTotal) / item.quantity,
          taxRatePercent: Number(item.taxRateSnapshot),
        }),
      );
      // Discount is intentionally not recomputed here — it's re-entered at
      // checkout time for the merged bill, same as any other order.
      const totals = computeOrderTotals(lines);

      const result = await tx.order.update({
        where: { id: targetOrderId },
        data: {
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.subtotal,
        },
        include: { items: true },
      });

      await tx.order.update({
        where: { id: sourceOrderId },
        data: {
          status: 'CANCELLED',
          notes: `Merged into order ${target.orderNumber}`,
        },
      });

      if (source.tableId && source.tableId !== target.tableId) {
        await this.releaseTableIfIdle(tx, source.tableId, sourceOrderId);
      }

      return result;
    });

    this.realtime.emitToBranch(branchId, 'order.updated', {
      id: targetOrderId,
    });
    this.realtime.emitToBranch(branchId, 'order.updated', {
      id: sourceOrderId,
    });
    return this.getOrder(branchId, updated.id);
  }

  private buildLine(
    cartItem: CartItemDto,
    menuItemById: Map<string, Prisma.MenuItemGetPayload<Record<string, never>>>,
    modifierById: Map<string, Prisma.ModifierGetPayload<Record<string, never>>>,
    taxMode: TaxMode,
    allowCustomPortion: boolean,
  ) {
    const menuItem = menuItemById.get(cartItem.menuItemId);
    if (!menuItem) throw new BadRequestException('Menu item not found');

    // Portion decides the base price and a label baked into the name
    // snapshot, so KOTs, receipts, KDS and reports all show "(Half)" etc.
    let portionBase = Number(menuItem.price);
    let portionSuffix = '';
    if (cartItem.portion === 'HALF' || cartItem.portion === 'FULL') {
      if (menuItem.halfPrice == null) {
        throw new BadRequestException(
          `${menuItem.name} has no half/full portions`,
        );
      }
      if (cartItem.portion === 'HALF') portionBase = Number(menuItem.halfPrice);
      // Staff may type their own price for Half/Full too.
      if (allowCustomPortion && cartItem.customPrice != null) {
        portionBase = cartItem.customPrice;
      }
      portionSuffix = cartItem.portion === 'HALF' ? ' (Half)' : ' (Full)';
    } else if (cartItem.portion === 'CUSTOM') {
      if (!allowCustomPortion) {
        throw new BadRequestException('Custom portions are staff-only');
      }
      if (cartItem.customPrice == null) {
        throw new BadRequestException('Custom portion needs a price');
      }
      portionBase = cartItem.customPrice;
      portionSuffix = ` (${cartItem.customLabel || 'Custom'})`;
    }

    const selectedModifiers = cartItem.modifierIds.map((id) => {
      const modifier = modifierById.get(id);
      if (!modifier) throw new BadRequestException('Modifier not found');
      return modifier;
    });

    const basePrice = portionBase;
    const modifierTotal = selectedModifiers.reduce(
      (sum, m) => sum + Number(m.priceAdjustment),
      0,
    );
    const taxRatePercent = Number(menuItem.taxRatePercent);
    // In EXCLUSIVE mode (US sales tax) menuItem.price + modifiers is the
    // pre-tax price, so it's grossed up to the inclusive amount here — the
    // one conversion point; everything past this line (priceLine, the
    // stored lineTotal/unitPriceSnapshot, receipts) works off that
    // inclusive figure exactly as the original India-only pricing did, so
    // "qty × unit price" on a receipt still reconciles to the line total.
    const unitPriceInclusive = toEffectiveInclusiveUnitPrice(
      round2(basePrice + modifierTotal),
      taxRatePercent,
      taxMode,
    );

    const priced = priceLine({
      quantity: cartItem.quantity,
      unitPriceInclusive,
      taxRatePercent,
    });

    return {
      cartItem,
      menuItem: {
        id: menuItem.id,
        name: menuItem.name + portionSuffix,
        // This becomes OrderItem.unitPriceSnapshot. It must be the full
        // inclusive per-unit price (base + modifiers, grossed up for
        // EXCLUSIVE tax), otherwise the receipt shows a rate that cannot be
        // multiplied by the quantity to reach its own line total. Modifier
        // names are printed under the item, so they are not double-counted.
        price: unitPriceInclusive,
        taxRatePercent,
      },
      selectedModifiers,
      priced,
    };
  }

  // Next number for today: highest existing sequence + 1, not a row count. A
  // count collides with an existing number as soon as any earlier order of the
  // day has been deleted (orders.delete), and that surfaced as a 409 on the
  // unique (branchId, orderNumber) index.
  private async nextOrderNumber(
    branchId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    // BSI-BUGHUNT-2026-12-19 (Medium): the day bucket must follow the
    // restaurant's local calendar, not UTC — for a Greek branch (UTC+2/+3)
    // orders between local and UTC midnight were numbered under the previous
    // day. The tz comes from the branch's restaurant when the tx exposes the
    // model (it may be absent in test doubles); without it the date part
    // falls back to UTC, which is the pre-fix behavior, only for callers
    // that never carried a timezone anyway.
    let datePart: string;
    try {
      const branch = await tx.branch.findUnique({
        where: { id: branchId },
        select: { restaurant: { select: { timezone: true } } },
      });
      const tz = branch?.restaurant?.timezone ?? 'UTC';
      datePart = localDate(new Date(), tz).replace(/-/g, '');
    } catch {
      datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    }
    // Held until the transaction ends, so the next order sees this one's number. (executeRaw: the function returns void.)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'order-number:' + branchId + ':' + datePart}))`;
    const latest = await tx.order.findFirst({
      where: { branchId, orderNumber: { startsWith: `${datePart}-` } },
      orderBy: { orderNumber: 'desc' },
      select: { orderNumber: true },
    });
    const last = latest ? Number(latest.orderNumber.split('-')[1]) : 0;
    const next = (Number.isFinite(last) ? last : 0) + 1;
    return `${datePart}-${String(next).padStart(4, '0')}`;
  }

  /**
   * Every selected modifier must belong to a group attached to that menu
   * item in this branch — otherwise a caller could price an item with some
   * other item's (or another tenant's) modifiers. For guest-facing orders
   * the group's min/max/required limits are enforced too.
   */
  private async validateModifierSelections(
    branchId: string,
    items: CartItemDto[],
    enforceLimits: boolean,
  ) {
    if (!enforceLimits && items.every((i) => i.modifierIds.length === 0))
      return;
    const links = await this.prisma.menuItemModifierGroup.findMany({
      where: {
        menuItemId: { in: [...new Set(items.map((i) => i.menuItemId))] },
        modifierGroup: { branchId },
      },
      include: {
        modifierGroup: {
          include: {
            modifiers: { where: { isActive: true }, select: { id: true } },
          },
        },
      },
    });
    for (const item of items) {
      const groups = links
        .filter((l) => l.menuItemId === item.menuItemId)
        .map((l) => l.modifierGroup);
      const allowed = new Set(
        groups.flatMap((g) => g.modifiers.map((m) => m.id)),
      );
      if (item.modifierIds.some((id) => !allowed.has(id))) {
        throw new BadRequestException(
          'A selected option is not available for this item',
        );
      }
      if (!enforceLimits) continue;
      for (const g of groups) {
        const picked = item.modifierIds.filter((id) =>
          g.modifiers.some((m) => m.id === id),
        ).length;
        const min = g.isRequired ? Math.max(1, g.minSelect) : g.minSelect;
        if (picked < min || picked > g.maxSelect) {
          throw new BadRequestException(
            `Choose ${min === g.maxSelect ? min : `${min}–${g.maxSelect}`} option(s) for "${g.name}"`,
          );
        }
      }
    }
  }

  /** True when a scheduled order is still too far off to cook. */
  private isDeferred(scheduledFor?: Date): boolean {
    return (
      !!scheduledFor &&
      scheduledFor.getTime() > Date.now() + OrdersService.SCHEDULE_LEAD_MS
    );
  }

  private static readonly SCHEDULE_LEAD_MS = 25 * 60_000;

  /**
   * Sends scheduled orders to the kitchen once they are within the lead
   * window. Safe to call repeatedly: an order that already has tickets (or
   * is still awaiting acceptance / was rejected) is skipped.
   */
  async releaseDueScheduledOrders(): Promise<number> {
    const due = await this.prisma.order.findMany({
      where: {
        status: 'OPEN',
        acceptance: { in: ['NOT_REQUIRED', 'ACCEPTED'] },
        scheduledFor: {
          lte: new Date(Date.now() + OrdersService.SCHEDULE_LEAD_MS),
        },
        kots: { none: {} },
      },
      include: { items: true },
    });
    for (const order of due) {
      await this.prisma.$transaction((tx) =>
        this.generateKots(tx, order.id, order.branchId, order.items),
      );
      this.realtime.emitToBranch(order.branchId, 'kot.updated', {
        orderId: order.id,
      });
      try {
        await this.notifications.notifyByPermission(
          order.branchId,
          'kds.manage',
          {
            type: 'order.new',
            title: 'Scheduled order is due',
            body: `Order ${order.orderNumber} (${order.type.replace('_', ' ')})`,
            entity: 'Order',
            entityId: order.id,
          },
        );
      } catch (err) {
        this.logger.warn(
          `Failed to notify scheduled order ${order.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return due.length;
  }

  private async generateKots(
    tx: Prisma.TransactionClient,
    orderId: string,
    branchId: string,
    orderItems: { id: string; menuItemId: string }[],
  ) {
    const stationLookup = await tx.menuItem.findMany({
      where: { id: { in: orderItems.map((i) => i.menuItemId) } },
      select: { id: true, stationId: true },
    });
    const stationByMenuItem = new Map(
      stationLookup.map((m) => [m.id, m.stationId]),
    );

    const itemsByStation = new Map<string | null, typeof orderItems>();
    for (const item of orderItems) {
      const stationId = stationByMenuItem.get(item.menuItemId) ?? null;
      const bucket = itemsByStation.get(stationId) ?? [];
      bucket.push(item);
      itemsByStation.set(stationId, bucket);
    }

    // Start after any KOTs this order already has — addItems() can call this
    // a second time for a later round, and ticket numbers must stay unique
    // per order for kitchen staff to tell rounds apart.
    let ticketSeq = (await tx.kot.count({ where: { orderId } })) + 1;
    for (const [stationId, items] of itemsByStation) {
      const kot = await tx.kot.create({
        data: {
          orderId,
          stationId: stationId ?? undefined,
          ticketNumber: `${orderId.slice(-6)}-${ticketSeq++}`,
          items: { create: items.map((item) => ({ orderItemId: item.id })) },
        },
      });
      this.realtime.emitToBranch(branchId, 'kot.created', {
        id: kot.id,
        stationId,
      });
    }
  }

  // Moves a kitchen ticket one step forward (NEW -> ACCEPTED -> PREPARING ->
  // READY -> SERVED). The move is checked against the shared state machine and
  // applied as a compare-and-set on the status the caller saw, so a stale
  // screen or a double tap can neither skip a step nor repeat one. Asking for
  // the status the ticket already has is a harmless no-op (no second
  // timestamp, event or notification).
  async updateKotStatus(
    branchId: string,
    kotId: string,
    status: string,
    userId?: string,
  ) {
    if (!(KOT_FORWARD_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException(
        'A ticket can only move to accepted, preparing, ready or served - use reject to decline it',
      );
    }
    const target = status as (typeof KOT_FORWARD_STATUSES)[number];
    const kot = await this.prisma.kot.findFirst({
      where: { id: kotId, order: { branchId } },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            table: { select: { assignedWaiterId: true, number: true } },
          },
        },
      },
    });
    if (!kot) throw new NotFoundException('KOT not found');
    if (kot.status === target) return kot;
    if (!canTransitionKot(kot.status, target)) {
      throw new ConflictException(
        `This ticket is ${kot.status.toLowerCase()} - it cannot move to ${target.toLowerCase()}. Refresh to see its current state.`,
      );
    }

    const now = new Date();
    const stamps: Prisma.KotUpdateManyMutationInput = {};
    if (target === 'ACCEPTED') stamps.acceptedAt = now;
    if (target === 'READY') stamps.readyAt = now;
    if (target === 'SERVED') stamps.servedAt = now;

    const updated = await this.prisma.$transaction(async (tx) => {
      const moved = await tx.kot.updateMany({
        where: { id: kotId, status: kot.status },
        data: {
          status: target,
          ...stamps,
          ...(target === 'ACCEPTED' && userId ? { acceptedById: userId } : {}),
        },
      });
      if (moved.count === 0) {
        throw new ConflictException(
          'This ticket was just updated by someone else - refresh to see its current state',
        );
      }
      await tx.kotItem.updateMany({
        where: { kotId },
        data: { status: target },
      });
      return tx.kot.findUniqueOrThrow({ where: { id: kotId } });
    });

    this.realtime.emitToBranch(branchId, 'kot.updated', updated);
    this.realtime.emitToBranch(branchId, 'order.updated', {
      id: kot.order.id,
    });
    await this.audit.record({
      userId,
      action: 'kot.status_changed',
      entity: 'Kot',
      entityId: kotId,
      metadata: {
        orderNumber: kot.order.orderNumber,
        ticketNumber: kot.ticketNumber,
        from: kot.status,
        to: target,
      },
    });

    // Waiter assignment lives on Table (assignedWaiterId), not Order — a
    // KOT's order carries a table only for dine-in; takeaway/delivery orders
    // have no table and therefore no assigned waiter to notify, which is
    // exactly the "skip silently if not set" case.
    const assignedWaiterId = kot.order.table?.assignedWaiterId;
    if (target === 'READY' && assignedWaiterId) {
      try {
        await this.notifications.notifyUser(assignedWaiterId, branchId, {
          type: 'order.ready',
          title: 'Order ready',
          body: kot.order.table
            ? `Order ${kot.order.orderNumber} — Table ${kot.order.table.number} is ready to serve`
            : `Order ${kot.order.orderNumber} is ready to serve`,
          entity: 'Order',
          entityId: kot.order.id,
        });
      } catch (err) {
        this.logger.warn(
          `Failed to send order.ready notification for order ${kot.order.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return updated;
  }

  // The kitchen declining a ticket. It is never a silent disappearance: the
  // ticket is kept as REJECTED with who/when/why, the guest-facing order is
  // updated to match, and an audit row is written.
  //   - NEW / ACCEPTED: any kitchen user may reject.
  //   - PREPARING: food is already in progress, so the caller must confirm it
  //     explicitly and hold orders.cancel as well (checked by the controller
  //     via `mayRejectStarted`).
  //   - READY / SERVED / already withdrawn: not rejectable.
  // If this was the order's only live ticket and nothing is paid, the whole
  // order is withdrawn (source KITCHEN_REJECTED) so the table is freed and the
  // order stops showing as open. If other rounds are still live, only this
  // ticket's lines come off the bill.
  async rejectKot(
    branchId: string,
    kotId: string,
    userId: string,
    input: {
      reason: string;
      confirmStarted?: boolean;
      mayRejectStarted: boolean;
    },
  ) {
    const reason = input.reason.trim();
    if (!reason) throw new BadRequestException('A reason is required');
    const kot = await this.prisma.kot.findFirst({
      where: { id: kotId, order: { branchId } },
      include: {
        items: { include: { orderItem: true } },
        order: { include: { kots: true, payments: true } },
      },
    });
    if (!kot) throw new NotFoundException('KOT not found');
    const current = kot.status;
    if (current === 'REJECTED') return kot;
    if (!canTransitionKot(current, 'REJECTED')) {
      throw new ConflictException(
        `This ticket is ${current.toLowerCase()} - it can no longer be rejected`,
      );
    }
    const started = (KOT_STARTED_STATUSES as readonly string[]).includes(
      current,
    );
    if (started) {
      if (!input.mayRejectStarted) {
        throw new ForbiddenException(
          'The kitchen has already started this ticket - only a manager can reject it',
        );
      }
      if (!input.confirmStarted) {
        throw new ConflictException({
          statusCode: 409,
          code: 'KITCHEN_STARTED',
          message:
            'This ticket is already being prepared. Confirm to reject it anyway - the food in progress will be wasted.',
        });
      }
    }
    const order = kot.order;
    if (order.status !== 'OPEN') {
      throw new ConflictException('This order is no longer open');
    }
    if (order.payments.length > 0) {
      throw new BadRequestException(
        'This order already has a payment - refund it instead of rejecting a ticket',
      );
    }

    const otherLive = order.kots.some(
      (k) => k.id !== kotId && !['CANCELLED', 'REJECTED'].includes(k.status),
    );
    const lineIds = kot.items.map((i) => i.orderItemId);
    const rejectedLines = kot.items.map((i) => ({
      item: i.orderItem.nameSnapshot,
      quantity: i.orderItem.quantity,
      lineTotal: i.orderItem.lineTotal.toString(),
    }));

    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.kot.updateMany({
        where: { id: kotId, status: kot.status },
        data: {
          status: 'REJECTED',
          rejectedAt: new Date(),
          rejectedById: userId,
          rejectReason: reason,
        },
      });
      if (moved.count === 0) {
        throw new ConflictException(
          'This ticket was just updated by someone else - refresh to see its current state',
        );
      }
      await tx.kotItem.updateMany({
        where: { kotId },
        data: { status: 'CANCELLED' },
      });

      if (!otherLive) {
        const flipped = await tx.order.updateMany({
          where: { id: order.id, status: 'OPEN' },
          data: {
            status: 'CANCELLED',
            cancelReason: reason,
            cancelledAt: new Date(),
            cancelledById: userId,
            cancelSource: 'KITCHEN_REJECTED',
          },
        });
        if (flipped.count === 0) {
          throw new ConflictException(
            'This order was just paid or changed - refresh and check it',
          );
        }
        await this.releaseTableIfIdle(tx, order.tableId, order.id);
        return;
      }

      // Another round is still being worked: take only this ticket's lines
      // off the bill so the guest is not charged for what was refused. Its
      // KotItem rows are removed with the lines, so the rejected lines are
      // preserved in the audit snapshot below.
      if (lineIds.length > 0) {
        // The checks above ran before the transaction; a checkout committed
        // in between must not take lines off a bill money already settled.
        await this.assertNoPaymentsTx(tx, order.id);
        await this.assertOrderStillOpenTx(tx, order.id);
        await tx.orderItem.deleteMany({ where: { id: { in: lineIds } } });
        await this.recomputeTotals(tx, order.id);
      }
    });

    this.realtime.emitToBranch(branchId, 'kot.updated', {
      id: kotId,
      orderId: order.id,
      status: 'REJECTED',
    });
    this.emitOrderWithdrawn(
      branchId,
      order.id,
      otherLive ? null : order.tableId,
    );
    if (otherLive) {
      this.realtime.emitToBranch(branchId, 'order.updated', { id: order.id });
    }
    await this.audit.record({
      userId,
      action: 'kot.rejected',
      entity: 'Kot',
      entityId: kotId,
      metadata: {
        orderNumber: order.orderNumber,
        ticketNumber: kot.ticketNumber,
        from: current,
        reason,
        wholeOrderCancelled: !otherLive,
        kitchenStarted: started,
        lines: rejectedLines,
      },
    });

    try {
      await this.notifications.notifyByPermission(branchId, 'orders.create', {
        type: 'order.rejected',
        title: 'Kitchen rejected a ticket',
        body: `Order ${order.orderNumber}: ${reason}`,
        entity: 'Order',
        entityId: order.id,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to notify staff of rejected ticket ${kotId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    return this.prisma.kot.findUniqueOrThrow({ where: { id: kotId } });
  }

  async setKotPriority(branchId: string, kotId: string, isPriority: boolean) {
    const kot = await this.prisma.kot.findFirst({
      where: { id: kotId, order: { branchId } },
    });
    if (!kot) throw new NotFoundException('KOT not found');

    const updated = await this.prisma.kot.update({
      where: { id: kotId },
      data: { isPriority },
    });
    this.realtime.emitToBranch(branchId, 'kot.updated', updated);
    return updated;
  }
}
