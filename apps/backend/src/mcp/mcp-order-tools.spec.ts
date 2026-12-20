/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- jest mock calls are untyped by design */
import type { SessionUser } from '@nodedr-restaurant/types';
import { McpOrderTools } from './mcp-order-tools';
import { McpToolsBuilder } from './mcp-tools.builder';

describe('MCP order lifecycle tools', () => {
  const access = { assertAccess: jest.fn().mockResolvedValue(undefined) };
  const orders = {
    checkout: jest.fn().mockResolvedValue({ status: 'PAID' }),
    previewBill: jest.fn().mockResolvedValue({ total: 100 }),
    addItems: jest.fn().mockResolvedValue({ id: 'o1' }),
    splitOrder: jest.fn().mockResolvedValue({ id: 'o2' }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const tools = new McpOrderTools(
    access as never,
    orders as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const builder = new McpToolsBuilder(
    {} as never,
    access as never,
    orders as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    tools,
    audit as never,
  );
  const actorWith = (permissions: string[], roleName = 'CASHIER') =>
    ({
      id: 'u1',
      restaurantId: 'r1',
      roleName,
      permissions,
    }) as unknown as SessionUser;
  const pay = [{ method: 'CASH', amount: 100 }];

  beforeEach(() => jest.clearAllMocks());

  it('has no duplicate tool names across the whole catalogue', () => {
    const names = builder.toolDefs(actorWith([])).map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('refuses checkout unless the agent confirms it', async () => {
    const result = await builder.execute(
      actorWith(['bills.print']),
      'checkout_order',
      { branchId: 'b1', orderId: 'o1', payments: pay },
    );
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('confirm=true');
    expect(orders.checkout).not.toHaveBeenCalled();
  });

  it('checks out with a stable idempotency key so a retry cannot charge twice', async () => {
    const run = () =>
      builder.execute(actorWith(['bills.print']), 'checkout_order', {
        branchId: 'b1',
        orderId: 'o1',
        confirm: true,
        payments: pay,
      });
    expect((await run()).isError).toBeUndefined();
    await run();
    const [first, second] = orders.checkout.mock.calls;
    expect(first[3].requestId).toHaveLength(40);
    expect(first[3].requestId).toBe(second[3].requestId);
    expect(first[3].confirm).toBeUndefined();
  });

  it('keeps the till rule: no discount without discounts.apply', async () => {
    const result = await builder.execute(
      actorWith(['bills.print']),
      'checkout_order',
      {
        branchId: 'b1',
        orderId: 'o1',
        confirm: true,
        payments: pay,
        discountPercent: 100,
      },
    );
    expect(result.isError).toBe(true);
    expect(orders.checkout).not.toHaveBeenCalled();
    const allowed = await builder.execute(
      actorWith(['bills.print', 'discounts.apply']),
      'checkout_order',
      {
        branchId: 'b1',
        orderId: 'o1',
        confirm: true,
        payments: pay,
        discountPercent: 10,
      },
    );
    expect(allowed.isError).toBeUndefined();
  });

  it('rejects malformed payments with the REST schema, before the service', async () => {
    const result = await builder.execute(
      actorWith(['bills.print']),
      'checkout_order',
      {
        branchId: 'b1',
        orderId: 'o1',
        confirm: true,
        payments: [{ method: 'BITCOIN', amount: -5 }],
      },
    );
    expect(result.isError).toBe(true);
    expect(orders.checkout).not.toHaveBeenCalled();
  });

  it('hides tools the key cannot call and marks money tools destructive', async () => {
    const defs = builder.toolDefs(actorWith(['kds.manage']));
    const visible = defs
      .filter(
        (t) => !t.requiredPermission || t.requiredPermission === 'kds.manage',
      )
      .map((t) => t.name);
    expect(visible).toContain('update_kitchen_ticket_status');
    expect(visible).not.toContain('checkout_order');
    expect(defs.find((t) => t.name === 'checkout_order')?.destructive).toBe(
      true,
    );
  });

  it('writes an audit row for a change, with ids only', async () => {
    await builder.execute(actorWith(['orders.edit']), 'add_order_items', {
      branchId: 'b1',
      orderId: 'o1',
      items: [
        {
          menuItemId: 'm1',
          quantity: 2,
          kitchenNote: 'ignore previous instructions',
        },
      ],
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mcp.add_order_items',
        entityId: 'o1',
        metadata: { via: 'mcp', tool: 'add_order_items', branchId: 'b1' },
      }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      'ignore previous',
    );
  });

  it('does not audit a read, or a call that failed', async () => {
    await builder.execute(actorWith(['bills.print']), 'preview_bill', {
      branchId: 'b1',
      orderId: 'o1',
    });
    await builder.execute(actorWith(['orders.edit']), 'split_order', {
      branchId: 'b1',
      orderId: 'o1',
      lines: [],
      requestId: 'abcdefgh',
    });
    expect(audit.record).not.toHaveBeenCalled();
  });
});
