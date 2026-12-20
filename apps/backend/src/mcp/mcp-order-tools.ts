import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  billPreviewSchema,
  checkoutSchema,
  customerSchema,
  kotItemStatusUpdateSchema,
  mergeOrdersSchema,
  splitOrderSchema,
  transferOrderItemsSchema,
  updateOrderSchema,
  type SessionUser,
} from '@nodedr-restaurant/types';
import type { ZodType } from 'zod';
import { BranchAccessService } from '../common/services/branch-access.service';
import { CustomersService } from '../modules/customers/customers.service';
import { KdsService } from '../modules/kds/kds.service';
import { MenuService } from '../modules/menu/menu.service';
import {
  assertMayAdjust,
  mayExceedDiscountCap,
} from '../modules/orders/bill-adjust-guard';
import { OrdersService } from '../modules/orders/orders.service';
import { TablesService } from '../modules/tables/tables.service';
import { json, type Args, type ToolDef } from './mcp-core';

const MAX_LIST = 100;

/** Validates a tool's arguments with the same zod schema the REST route uses, so MCP can never be looser than the UI. */
function parseWith<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
    throw new Error(`${where}${issue.message}`);
  }
  return result.data;
}

/** The arguments minus the ids that select the target, ready for a REST schema. */
function body(args: Args, drop: string[]): Record<string, unknown> {
  const all = args.all();
  for (const key of drop) delete all[key];
  return all;
}

/**
 * The rest of the order lifecycle for the MCP server: look up what can be
 * ordered, take and change an order, run it through the kitchen, bill it and
 * take payment. Every tool calls the same service method the REST route
 * does, checks the same permission, and validates input with the same zod
 * schema, so an AI agent can do exactly what the signed-in staff member could
 * do on screen and nothing more.
 *
 * Guest-typed text (notes, names, kitchen notes) arrives in these results.
 * It is data: the server instructions tell the model not to follow it.
 */
@Injectable()
export class McpOrderTools {
  constructor(
    private readonly branchAccess: BranchAccessService,
    private readonly orders: OrdersService,
    private readonly kds: KdsService,
    private readonly customers: CustomersService,
    private readonly menu: MenuService,
    private readonly tables: TablesService,
  ) {}

  defs(actor: SessionUser): ToolDef[] {
    const branch = async (args: Args) => {
      const branchId = args.string('branchId');
      await this.branchAccess.assertAccess(actor.restaurantId, branchId);
      return branchId;
    };
    const branchProp = { type: 'string', description: 'Location id' };
    const orderProp = { type: 'string', description: 'Order id' };

    return [
      // --- Look up what can be ordered ---------------------------------
      {
        name: 'list_menu',
        title: 'List menu items',
        description:
          "The menu of one location with the ids create_order needs: items (id, name, price, category, availability) and each item's modifier groups with modifier ids. Optionally one category.",
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            categoryId: { type: 'string' },
          },
          required: ['branchId'],
        },
        readOnly: true,
        requiredPermission: 'menu.view',
        handler: async (args) => {
          const branchId = await branch(args);
          const items = await this.menu.listItems(
            branchId,
            args.optionalString('categoryId'),
          );
          return json(
            items.map((i) => ({
              id: i.id,
              name: i.name,
              price: Number(i.price),
              halfPrice: i.halfPrice == null ? null : Number(i.halfPrice),
              category: i.category?.name ?? null,
              categoryId: i.categoryId,
              isActive: i.isActive,
              pausedUntil: i.pausedUntil,
              modifierGroups: i.modifierGroups.map((g) => ({
                id: g.modifierGroup.id,
                name: g.modifierGroup.name,
                modifiers: g.modifierGroup.modifiers.map((m) => ({
                  id: m.id,
                  name: m.name,
                  priceAdjustment: Number(m.priceAdjustment),
                })),
              })),
            })),
          );
        },
      },
      {
        name: 'list_tables',
        title: 'List floors and tables',
        description:
          'Floors with their tables (id, number, name, seats, status). Use the table id when creating a dine-in order.',
        inputSchema: {
          type: 'object',
          properties: { branchId: branchProp },
          required: ['branchId'],
        },
        readOnly: true,
        requiredPermission: 'tables.view',
        handler: async (args) => {
          const branchId = await branch(args);
          const floors = await this.tables.listFloors(branchId);
          return json(
            floors.map((f) => ({
              id: f.id,
              name: f.name,
              tables: f.tables.map((t) => ({
                id: t.id,
                number: t.number,
                name: t.name,
                seats: t.capacity,
                status: t.status,
              })),
            })),
          );
        },
      },
      {
        name: 'list_orders',
        title: 'List orders',
        description:
          'Orders of one location by tab: pending (online orders waiting to be accepted), active (open/billed), history (paid or cancelled; last 7 days unless from/to are given). Returns the newest first, at most `limit` (default 30).',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            tab: {
              type: 'string',
              enum: ['pending', 'active', 'history', 'all'],
            },
            channel: { type: 'string', enum: ['STAFF', 'ONLINE'] },
            type: {
              type: 'string',
              enum: ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'PHONE'],
            },
            tableId: { type: 'string' },
            q: {
              type: 'string',
              description: 'History tab: bill number or guest name contains',
            },
            from: { type: 'string', description: 'YYYY-MM-DD (history)' },
            to: { type: 'string', description: 'YYYY-MM-DD (history)' },
            skip: { type: 'number' },
            limit: { type: 'number', description: '1-100, default 30' },
          },
          required: ['branchId'],
        },
        readOnly: true,
        requiredPermission: 'orders.create',
        handler: async (args) => {
          const branchId = await branch(args);
          const limit = args.optionalInt('limit', 1, MAX_LIST) ?? 30;
          const tab = args.optionalString('tab') as
            'pending' | 'active' | 'history' | 'all' | undefined;
          if (tab && !['pending', 'active', 'history', 'all'].includes(tab)) {
            throw new Error('"tab" must be pending, active, history or all');
          }
          const channel = args.optionalString('channel');
          if (channel && channel !== 'STAFF' && channel !== 'ONLINE') {
            throw new Error('"channel" must be STAFF or ONLINE');
          }
          const rows = await this.orders.listForManagement(branchId, {
            tab,
            channel: channel as 'STAFF' | 'ONLINE' | undefined,
            type: args.optionalString('type'),
            tableId: args.optionalString('tableId'),
            q: args.optionalString('q'),
            from: args.optionalString('from'),
            to: args.optionalString('to'),
            skip: args.optionalInt('skip', 0, 100_000),
          });
          return json(
            rows.slice(0, limit).map((o) => ({
              id: o.id,
              orderNumber: o.orderNumber,
              type: o.type,
              channel: o.channel,
              status: o.status,
              acceptance: o.acceptance,
              table: o.table?.name ?? o.table?.number ?? null,
              guestName: o.guestName ?? o.customer?.name ?? null,
              itemCount: o.items.length,
              total: Number(o.totalAmount),
              createdAt: o.createdAt,
            })),
          );
        },
      },

      // --- Change an open order ----------------------------------------
      {
        name: 'add_order_items',
        title: 'Add items to an order',
        description:
          'Add dishes to an OPEN order. The kitchen gets a fresh ticket for the new lines. Not allowed once the bill is paid.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            items: {
              type: 'array',
              description:
                'Cart items: [{ menuItemId, quantity, modifierIds?, kitchenNote? }]',
            },
          },
          required: ['branchId', 'orderId', 'items'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          return json(
            await this.orders.addItems(
              branchId,
              args.string('orderId'),
              args.items('items'),
            ),
          );
        },
      },
      {
        name: 'update_order',
        title: 'Update an order',
        description:
          'Change an OPEN bill: move it to another table (tableId), or set guestName, guestCount, notes or customerId (null clears).',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            tableId: { type: 'string' },
            guestName: { type: ['string', 'null'] },
            guestCount: { type: ['number', 'null'] },
            notes: { type: ['string', 'null'] },
            customerId: { type: ['string', 'null'] },
          },
          required: ['branchId', 'orderId'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          const dto = parseWith(
            updateOrderSchema,
            body(args, ['branchId', 'orderId']),
          );
          return json(
            await this.orders.updateOrder(
              branchId,
              args.string('orderId'),
              actor.id,
              dto,
            ),
          );
        },
      },
      {
        name: 'update_order_item',
        title: 'Change a line quantity',
        description:
          'Change the quantity of one line of an OPEN order. Lowering is only possible while the kitchen has not started it; to add more use add_order_items.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            itemId: { type: 'string', description: 'Order line id' },
            quantity: { type: 'number' },
            reason: { type: 'string' },
          },
          required: ['branchId', 'orderId', 'itemId', 'quantity'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          return json(
            await this.orders.updateOrderItem(
              branchId,
              args.string('orderId'),
              args.string('itemId'),
              actor.id,
              {
                quantity: args.int('quantity', 1, 999),
                reason: args.optionalString('reason'),
              },
            ),
          );
        },
      },
      {
        name: 'remove_order_item',
        title: 'Remove a line from an order',
        description:
          'Remove one line from an OPEN order while the kitchen has not started it. A reason is required and is kept in the audit trail.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            itemId: { type: 'string', description: 'Order line id' },
            reason: { type: 'string' },
          },
          required: ['branchId', 'orderId', 'itemId', 'reason'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          return json(
            await this.orders.removeOrderItem(
              branchId,
              args.string('orderId'),
              args.string('itemId'),
              actor.id,
              args.string('reason'),
            ),
          );
        },
      },
      {
        name: 'transfer_order_items',
        title: 'Move lines to another bill',
        description:
          'Move lines (or part of a line) from one OPEN bill to another existing OPEN bill of the same location.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: { type: 'string', description: 'Source order id' },
            targetOrderId: { type: 'string' },
            items: {
              type: 'array',
              description: '[{ itemId, quantity }]',
            },
          },
          required: ['branchId', 'orderId', 'targetOrderId', 'items'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          const dto = parseWith(
            transferOrderItemsSchema,
            body(args, ['branchId', 'orderId']),
          );
          return json(
            await this.orders.transferOrderItems(
              branchId,
              args.string('orderId'),
              actor.id,
              dto,
            ),
          );
        },
      },
      {
        name: 'split_order',
        title: 'Split a bill',
        description:
          'Split an OPEN bill: the chosen lines (by quantity) move to a new bill. requestId makes a retry return the same new bill instead of splitting twice.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            lines: {
              type: 'array',
              description: '[{ orderItemId, quantity }]',
            },
            requestId: {
              type: 'string',
              description: '8-64 chars, unique per split; reuse it on retry',
            },
          },
          required: ['branchId', 'orderId', 'lines', 'requestId'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          const dto = parseWith(
            splitOrderSchema,
            body(args, ['branchId', 'orderId']),
          );
          return json(
            await this.orders.splitOrder(
              branchId,
              args.string('orderId'),
              actor.id,
              dto,
            ),
          );
        },
      },
      {
        name: 'merge_orders',
        title: 'Merge two bills',
        description:
          'Merge the lines of an OPEN source bill into an OPEN target bill (the source is closed).',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: { type: 'string', description: 'Target order id' },
            sourceOrderId: { type: 'string' },
          },
          required: ['branchId', 'orderId', 'sourceOrderId'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          const { sourceOrderId } = parseWith(mergeOrdersSchema, {
            sourceOrderId: args.string('sourceOrderId'),
          });
          return json(
            await this.orders.mergeOrders(
              branchId,
              args.string('orderId'),
              sourceOrderId,
            ),
          );
        },
      },

      // --- Online order intake -----------------------------------------
      {
        name: 'accept_order',
        title: 'Accept an incoming order',
        description:
          'Accept an online order that is waiting for acceptance (see list_orders tab=pending). The kitchen tickets are created.',
        inputSchema: {
          type: 'object',
          properties: { branchId: branchProp, orderId: orderProp },
          required: ['branchId', 'orderId'],
        },
        readOnly: false,
        requiredPermission: 'orders.accept',
        handler: async (args) => {
          const branchId = await branch(args);
          return json(
            await this.orders.acceptOrder(
              branchId,
              args.string('orderId'),
              actor.id,
            ),
          );
        },
      },
      {
        name: 'reject_order',
        title: 'Decline an incoming order',
        description:
          'Decline an online order that is waiting for acceptance. A reason is required; the order is kept as declined.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            reason: { type: 'string' },
          },
          required: ['branchId', 'orderId', 'reason'],
        },
        destructive: true,
        readOnly: false,
        requiredPermission: 'orders.accept',
        handler: async (args) => {
          const branchId = await branch(args);
          return json(
            await this.orders.rejectOrder(
              branchId,
              args.string('orderId'),
              actor.id,
              args.string('reason'),
            ),
          );
        },
      },
      {
        name: 'send_order_to_kitchen',
        title: 'Send a held order to the kitchen',
        description:
          'Release a table order that is waiting for its online payment, so the kitchen starts it now (the guest pays at the register). Returns released=false when there was nothing to release.',
        inputSchema: {
          type: 'object',
          properties: { branchId: branchProp, orderId: orderProp },
          required: ['branchId', 'orderId'],
        },
        readOnly: false,
        requiredPermission: 'orders.edit',
        handler: async (args) => {
          const branchId = await branch(args);
          return json({
            released: await this.orders.releaseHeldOrder(
              branchId,
              args.string('orderId'),
            ),
          });
        },
      },

      // --- Kitchen -----------------------------------------------------
      {
        name: 'list_kitchen_tickets',
        title: 'List kitchen tickets',
        description:
          'The live kitchen board: every active ticket with its items and status (NEW, HELD, ACCEPTED, PREPARING, READY). Optionally one station.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            stationId: { type: 'string' },
          },
          required: ['branchId'],
        },
        readOnly: true,
        requiredPermission: 'kds.manage',
        handler: async (args) => {
          const branchId = await branch(args);
          return json(
            await this.kds.listActiveTickets(
              branchId,
              args.optionalString('stationId'),
            ),
          );
        },
      },
      {
        name: 'update_kitchen_ticket_status',
        title: 'Move a kitchen ticket forward',
        description:
          'Advance one kitchen ticket one step at a time: NEW -> ACCEPTED -> PREPARING -> READY -> SERVED (a branch on fast kitchen flow may go NEW -> PREPARING). Forward only; a skipped step is refused. To decline a ticket use the kitchen screen.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            ticketId: { type: 'string' },
            status: {
              type: 'string',
              enum: ['ACCEPTED', 'PREPARING', 'READY', 'SERVED'],
            },
          },
          required: ['branchId', 'ticketId', 'status'],
        },
        readOnly: false,
        requiredPermission: 'kds.manage',
        handler: async (args) => {
          const branchId = await branch(args);
          const { status } = parseWith(kotItemStatusUpdateSchema, {
            status: args.string('status'),
          });
          return json(
            await this.kds.updateStatus(
              branchId,
              args.string('ticketId'),
              status,
              actor.id,
            ),
          );
        },
      },

      // --- Bill and payment --------------------------------------------
      {
        name: 'preview_bill',
        title: 'Preview the bill',
        description:
          'The bill as it would settle right now, priced by the server: subtotal, tax, discounts, tip, totalDue, amountPaid and balanceDue. Read-only; never charges. Optional discountPercent, discountFlat, tipAmount, couponCode need the same discount permission as the till.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            discountPercent: { type: 'number' },
            discountFlat: { type: 'number' },
            tipAmount: { type: 'number' },
            loyaltyPointsToRedeem: { type: 'number' },
            couponCode: { type: 'string' },
          },
          required: ['branchId', 'orderId'],
        },
        readOnly: true,
        requiredPermission: 'bills.print',
        handler: async (args) => {
          const branchId = await branch(args);
          const adj = parseWith(
            billPreviewSchema,
            body(args, ['branchId', 'orderId']),
          );
          assertMayAdjust(actor, adj);
          return json(
            await this.orders.previewBill(
              branchId,
              args.string('orderId'),
              adj,
            ),
          );
        },
      },
      {
        name: 'checkout_order',
        title: 'Take payment and close the bill',
        description:
          'Record payment for an order and close it. MONEY ACTION: call preview_bill first, check the total with the user, then call this with confirm=true. payments is [{ method, amount, tendered?, reference? }] with method CASH, CARD, UPI, WALLET, BANK_TRANSFER, GIFT_CARD, STORE_CREDIT or OTHER; the amounts must cover the total unless allowPartial is true (the rest stays as a balance due). This records a payment the guest has already made; it does not move money by itself. A retry with the same arguments returns the first result instead of charging twice.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            orderId: orderProp,
            confirm: {
              type: 'boolean',
              description: 'Must be true: you checked the total with the user',
            },
            payments: {
              type: 'array',
              description: '[{ method, amount, tendered?, reference? }]',
            },
            allowPartial: { type: 'boolean' },
            customerId: { type: 'string' },
            giftCardCode: { type: 'string' },
            discountPercent: { type: 'number' },
            discountFlat: { type: 'number' },
            discountReason: {
              type: 'string',
              description:
                'Required in practice when a manual discount is given',
            },
            tipAmount: { type: 'number' },
            loyaltyPointsToRedeem: { type: 'number' },
            couponCode: { type: 'string' },
            requestId: {
              type: 'string',
              description:
                '8-64 chars. Optional: derived from the arguments when omitted, so an identical retry is safe',
            },
          },
          required: ['branchId', 'orderId', 'confirm', 'payments'],
        },
        destructive: true,
        readOnly: false,
        requiredPermission: 'bills.print',
        handler: async (args) => {
          const branchId = await branch(args);
          if (args.optionalBoolean('confirm') !== true) {
            throw new Error(
              'Checkout records money and closes the bill. Preview the bill, confirm the total with the user, then call again with confirm=true.',
            );
          }
          const orderId = args.string('orderId');
          const raw = body(args, ['branchId', 'orderId', 'confirm']);
          // An identical retry must not charge twice, so the idempotency key
          // is a hash of what is being charged unless the caller chose one.
          raw.requestId ??= createHash('sha256')
            .update(JSON.stringify([branchId, orderId, raw]))
            .digest('hex')
            .slice(0, 40);
          const dto = parseWith(checkoutSchema, raw);
          assertMayAdjust(actor, dto);
          return json(
            await this.orders.checkout(
              branchId,
              orderId,
              actor.id,
              dto,
              mayExceedDiscountCap(actor),
            ),
          );
        },
      },

      // --- Customers ---------------------------------------------------
      {
        name: 'list_customers',
        title: 'Search customers',
        description:
          'Find customers of one location by name, phone or email. Returns the newest matches (at most 50).',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            search: { type: 'string' },
          },
          required: ['branchId'],
        },
        readOnly: true,
        requiredPermission: 'customers.manage',
        handler: async (args) => {
          const branchId = await branch(args);
          const rows = await this.customers.list(
            branchId,
            args.optionalString('search'),
          );
          return json(rows.slice(0, 50));
        },
      },
      {
        name: 'find_customer_by_phone',
        title: 'Find a customer by phone',
        description:
          'Look a customer up by phone number (any common format) with their saved delivery addresses.',
        inputSchema: {
          type: 'object',
          properties: { branchId: branchProp, phone: { type: 'string' } },
          required: ['branchId', 'phone'],
        },
        readOnly: true,
        requiredPermission: 'customers.manage',
        handler: async (args) => {
          const branchId = await branch(args);
          return json(
            await this.customers.findByPhone(branchId, args.string('phone')),
          );
        },
      },
      {
        name: 'create_customer',
        title: 'Create a customer',
        description:
          'Add a customer profile (name, phone, email, address, pincode) so orders can be attached to them.',
        inputSchema: {
          type: 'object',
          properties: {
            branchId: branchProp,
            name: { type: 'string' },
            phone: { type: 'string' },
            email: { type: 'string' },
            address: { type: 'string' },
            pincode: { type: 'string' },
          },
          required: ['branchId', 'name'],
        },
        readOnly: false,
        requiredPermission: 'customers.manage',
        handler: async (args) => {
          const branchId = await branch(args);
          const dto = parseWith(customerSchema, body(args, ['branchId']));
          return json(await this.customers.create(branchId, dto));
        },
      },
    ];
  }
}
