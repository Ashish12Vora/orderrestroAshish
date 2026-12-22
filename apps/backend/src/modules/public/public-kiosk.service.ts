import { storedTimeZone } from '../../common/time';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { resolveTaxLabel, type KioskOrderDto } from '@nodedr-restaurant/types';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { assertMenuItemsAvailable } from '../menu/item-availability';
import { OrdersService } from '../orders/orders.service';
import { PublicMenuService } from './public-menu.service';

const SERVICE_LABEL = { DINE_IN: 'Dine-in', TAKEAWAY: 'Takeaway' } as const;
const MAX_ORDER_ATTEMPTS = 3;

/**
 * Self-service kiosk, reached only through the branch's opaque kioskToken.
 * Deliberately narrow: it can read the customer-visible menu and create one
 * KIOSK order at a time — never read back an order, list orders or touch any
 * staff data. Prices, modifiers and tax are all recomputed by OrdersService
 * (the same code the POS uses); nothing the client sends is trusted for money.
 */
@Injectable()
export class PublicKioskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly publicMenu: PublicMenuService,
    private readonly notifications: NotificationsService,
  ) {}

  private async resolveBranch(kioskToken: string) {
    // A short/garbage token can never match; avoids a pointless query.
    if (!/^[a-f0-9]{32}$/.test(kioskToken)) {
      throw new NotFoundException('This kiosk is not available');
    }
    const branch = await this.prisma.branch.findUnique({
      where: { kioskToken },
      include: { restaurant: true },
    });
    if (!branch || !branch.isActive) {
      throw new NotFoundException('This kiosk is not available');
    }
    return branch;
  }

  async getMenu(kioskToken: string) {
    const branch = await this.resolveBranch(kioskToken);
    const categories = await this.publicMenu.menuCategoriesForBranch(branch.id);
    return {
      restaurantName: branch.restaurant.name,
      branchName: branch.name,
      logoUrl: branch.restaurant.logoUrl ?? null,
      currency: branch.restaurant.currency,
      timezone: storedTimeZone(branch.restaurant.timezone),
      country: branch.country,
      taxMode: branch.taxMode,
      serviceChargePercent: branch.serviceChargePercent,
      serviceChargeFlat: branch.serviceChargeFlat,
      taxLabel: resolveTaxLabel(branch.taxRegime, branch.taxLabel),
      printerPaperWidthMm: branch.printerPaperWidthMm,
      services: {
        dineIn: branch.kioskDineInEnabled,
        takeaway: branch.kioskTakeawayEnabled,
      },
      // Empty categories are not worth a button on a touchscreen.
      categories: categories.filter((c) => c.items.length > 0),
    };
  }

  async createOrder(kioskToken: string, dto: KioskOrderDto) {
    const branch = await this.resolveBranch(kioskToken);
    // Emergency stop (Settings → Pause customer ordering): no new kiosk
    // orders while paused; staff POS is unaffected.
    if (branch.customerOrderingPaused) {
      throw new BadRequestException(
        'Online ordering is temporarily paused. Please order at the counter.',
      );
    }
    if (
      (dto.serviceType === 'DINE_IN' && !branch.kioskDineInEnabled) ||
      (dto.serviceType === 'TAKEAWAY' && !branch.kioskTakeawayEnabled)
    ) {
      throw new BadRequestException('That service option is not available');
    }

    // Retry of a submit we already completed: hand back the same order.
    const existing = await this.findByRequestId(branch.id, dto.requestId);
    if (existing) return this.present(existing, branch.restaurant.currency);

    await this.assertAvailable(branch.id, dto.items);

    const createdById = await this.resolveActor(branch.id);

    for (let attempt = 1; ; attempt++) {
      try {
        const order = await this.ordersService.createOrder(
          branch.id,
          createdById,
          {
            type: 'KIOSK',
            notes: `Kiosk · ${SERVICE_LABEL[dto.serviceType]}`,
            items: dto.items.map((i) => ({
              menuItemId: i.menuItemId,
              quantity: i.quantity,
              modifierIds: i.modifierIds,
              ...(i.weightGrams != null ? { weightGrams: i.weightGrams } : {}),
              ...(i.grossWeightGrams != null
                ? { grossWeightGrams: i.grossWeightGrams }
                : {}),
              ...(i.tareWeightGrams != null
                ? { tareWeightGrams: i.tareWeightGrams }
                : {}),
              ...(i.comboSelections?.length
                ? { comboSelections: i.comboSelections }
                : {}),
            })),
          },
          // ONLINE channel => category visibility + guest modifier limits
          // are enforced. Acceptance gate like QR orders: the order waits in
          // the Incoming strip unless the branch auto-confirms, so a leaked
          // kiosk URL can never fire kitchen tickets unreviewed.
          {
            channel: 'ONLINE',
            clientRequestId: dto.requestId,
            requireAcceptance: true,
          },
        );
        await this.alertOnBurst(branch.id, order.orderNumber);
        return this.present(order, branch.restaurant.currency);
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          // Either a concurrent duplicate submit (same requestId) ...
          const dup = await this.findByRequestId(branch.id, dto.requestId);
          if (dup) return this.present(dup, branch.restaurant.currency);
          // ... or two orders racing for the same daily order number.
          if (attempt < MAX_ORDER_ATTEMPTS) continue;
        }
        throw err;
      }
    }
  }

  /**
   * Burst alert: many unauthenticated kiosk orders in a few minutes usually
   * means the kiosk URL leaked or a script is firing orders. Staff get one
   * notification (and can hit Settings → Pause customer ordering in one tap);
   * the created-order throttle already bounds the rate itself.
   */
  private async alertOnBurst(branchId: string, latestOrderNumber: string) {
    try {
      const since = new Date(Date.now() - 5 * 60_000);
      const recent = await this.prisma.order.count({
        where: { branchId, type: 'KIOSK', createdAt: { gt: since } },
      });
      // Alert once per burst, not on every later order while the sliding
      // window stays above the threshold. A plain `recent === 10` check
      // can be skipped entirely when concurrent submissions all commit
      // before any count runs, so also require that no burst alert was
      // sent recently.
      if (recent >= 10) {
        const alreadyAlerted = await this.prisma.notification.findFirst({
          where: {
            branchId,
            type: 'kiosk.burst',
            createdAt: { gt: new Date(Date.now() - 30 * 60_000) },
          },
          select: { id: true },
        });
        if (!alreadyAlerted) {
          await this.notifications.notifyByPermission(
            branchId,
            'settings.manage',
            {
              type: 'kiosk.burst',
              title: 'Unusual burst of kiosk orders',
              body: `${recent} kiosk orders in the last 5 minutes (latest ${latestOrderNumber}). If these look wrong, pause customer ordering in Settings.`,
              entity: 'Branch',
              entityId: branchId,
            },
          );
        }
      }
    } catch {
      // Best-effort: the order itself already succeeded.
    }
  }

  private findByRequestId(branchId: string, clientRequestId: string) {
    return this.prisma.order.findFirst({
      where: { branchId, clientRequestId },
      include: { items: true },
    });
  }

  /** Items switched off (or removed) since the kiosk loaded its menu. */
  private async assertAvailable(
    branchId: string,
    items: KioskOrderDto['items'],
  ) {
    const ids = [...new Set(items.map((i) => i.menuItemId))];
    const found = await this.prisma.menuItem.findMany({
      where: { id: { in: ids }, branchId },
      select: {
        id: true,
        isActive: true,
        pausedUntil: true,
        category: { select: { isActive: true } },
      },
    });
    assertMenuItemsAvailable(ids, found);
  }

  // Order.createdById is a required FK and a kiosk has no staff login:
  // attribute to the first staff member linked to the branch, exactly as the
  // table-QR flow does when no waiter is assigned.
  private async resolveActor(branchId: string) {
    const link = await this.prisma.userBranch.findFirst({
      where: { branchId },
      orderBy: { userId: 'asc' },
    });
    if (!link) {
      throw new NotFoundException(
        'This branch has no staff to receive the order',
      );
    }
    return link.userId;
  }

  // Only what the confirmation/ticket needs: no ids, no staff, no payments.
  private present(
    order: {
      orderNumber: string;
      subtotal: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      totalAmount: Prisma.Decimal;
      createdAt: Date;
      notes: string | null;
      acceptance?: string | null;
      items: {
        nameSnapshot: string;
        quantity: number;
        lineTotal: Prisma.Decimal;
        comboComponents?: { nameSnapshot: string; quantity: number }[];
      }[];
    },
    currency: string,
  ) {
    return {
      orderNumber: order.orderNumber,
      createdAt: order.createdAt,
      currency,
      items: order.items.map((i) => ({
        name: i.nameSnapshot,
        quantity: i.quantity,
        lineTotal: i.lineTotal.toString(),
        ...(i.comboComponents?.length
          ? {
              comboComponents: i.comboComponents.map((c) => ({
                name: c.nameSnapshot,
                quantity: c.quantity,
              })),
            }
          : {}),
      })),
      subtotal: order.subtotal.toString(),
      taxAmount: order.taxAmount.toString(),
      totalAmount: order.totalAmount.toString(),
      // Kiosk orders are never paid by the kiosk itself.
      paid: false,
      // PENDING when the branch requires staff acceptance: the guest
      // confirmation must say the order awaits acceptance, not "sent".
      acceptance: order.acceptance ?? 'CONFIRMED',
    };
  }
}
