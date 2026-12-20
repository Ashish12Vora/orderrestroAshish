/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- jest mock calls are untyped by design */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { IntegrationsService } from './integrations.service';

describe('Integration API for other platforms', () => {
  const ctx = {
    id: 'k1',
    restaurantId: 'r1',
    branchId: null,
    scopes: ['orders:read', 'orders:cancel', 'menu:write'],
  };
  const prisma = {
    branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b1' }) },
    userBranch: {
      findFirst: jest.fn().mockResolvedValue({ userId: 'staff1' }),
    },
    order: { findMany: jest.fn(), findFirst: jest.fn() },
  };
  const orders = { cancelOrder: jest.fn().mockResolvedValue({}) };
  const menu = {
    setItemPause: jest.fn().mockResolvedValue({ id: 'm1', pausedUntil: null }),
  };
  const svc = new IntegrationsService(
    prisma as never,
    orders as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    menu as never,
  );
  const row = (id: string, at: string) => ({
    id,
    orderNumber: id,
    type: 'TAKEAWAY',
    status: 'OPEN',
    acceptance: 'ACCEPTED',
    kots: [],
    createdAt: new Date(at),
    items: [],
    payments: [],
    subtotal: 10,
    taxAmount: 0,
    discountAmount: 0,
    loyaltyDiscountAmount: 0,
    deliveryFee: 0,
    serviceChargeAmount: 0,
  });

  beforeEach(() => jest.clearAllMocks());

  it("pages the key's own orders with a keyset cursor", async () => {
    prisma.order.findMany.mockResolvedValue([
      row('o3', '2026-12-03T00:00:00Z'),
      row('o2', '2026-12-02T00:00:00Z'),
      row('o1', '2026-12-01T00:00:00Z'),
    ]);
    const page = await svc.listOrders(ctx, 'b1', { limit: 2 });
    expect(page.data.map((o) => o.id)).toEqual(['o3', 'o2']);
    expect(page.nextCursor).toEqual(expect.any(String));
    const where = prisma.order.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ branchId: 'b1', integrationKeyId: 'k1' });
    expect(prisma.order.findMany.mock.calls[0][0].take).toBe(3);

    prisma.order.findMany.mockResolvedValue([
      row('o1', '2026-12-01T00:00:00Z'),
    ]);
    const next = await svc.listOrders(ctx, 'b1', {
      limit: 2,
      cursor: page.nextCursor!,
    });
    expect(next.nextCursor).toBeNull();
    expect(prisma.order.findMany.mock.calls[1][0].where.OR).toBeDefined();
  });

  it('refuses customer details without the personal-data scope', async () => {
    await expect(
      svc.listOrders(ctx, 'b1', { limit: 5, include: 'customer' } as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('rejects a tampered cursor', async () => {
    await expect(
      svc.listOrders(ctx, 'b1', {
        limit: 5,
        cursor: 'bm90LWEtY3Vyc29y',
      }),
    ).rejects.toThrow('Invalid cursor');
  });

  it('cancels only an order the key placed, as the customer would', async () => {
    prisma.order.findFirst.mockResolvedValueOnce(null);
    await expect(
      svc.cancelOrder(ctx, 'b1', 'foreign', 'x'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(orders.cancelOrder).not.toHaveBeenCalled();

    prisma.order.findFirst.mockResolvedValue(row('o1', '2026-12-01T00:00:00Z'));
    await svc.cancelOrder(ctx, 'b1', 'o1', 'changed mind');
    expect(prisma.order.findFirst.mock.calls[1][0].where).toMatchObject({
      id: 'o1',
      integrationKeyId: 'k1',
    });
    expect(orders.cancelOrder).toHaveBeenCalledWith(
      'b1',
      'o1',
      'staff1',
      'changed mind',
      { source: 'CUSTOMER' },
    );
  });

  it('pauses and resumes a menu item', async () => {
    await svc.setMenuAvailability(ctx, 'b1', 'm1', {
      available: false,
      minutes: 30,
    });
    expect(menu.setItemPause).toHaveBeenLastCalledWith('b1', 'm1', 'staff1', {
      minutes: 30,
    });
    await svc.setMenuAvailability(ctx, 'b1', 'm1', { available: true });
    expect(menu.setItemPause).toHaveBeenLastCalledWith('b1', 'm1', 'staff1', {
      resume: true,
    });
  });
});
