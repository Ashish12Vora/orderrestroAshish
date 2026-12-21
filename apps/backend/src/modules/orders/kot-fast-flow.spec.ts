import { OrdersService } from './orders.service';

/**
 * Fast kitchen flow (branch opt-in): a NEW ticket may jump straight to
 * PREPARING ("Start cooking"). Without the flag the shared state machine
 * still refuses the skip — the strict default is unchanged.
 */
function setup(fastFlow: boolean) {
  const kot = {
    id: 'kot1',
    orderId: 'o1',
    branchId: 'b1',
    status: 'NEW',
    order: {
      id: 'o1',
      orderNumber: '20261209-0001',
      table: { assignedWaiterId: null, number: '4' },
    },
  };
  const tx = {
    kot: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue({ id: 'kot1', status: 'PREPARING' }),
    },
    kotItem: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    orderItem: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    kot: { findFirst: jest.fn().mockResolvedValue(kot) },
    branch: {
      findUnique: jest.fn().mockResolvedValue({ kdsFastFlow: fastFlow }),
    },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) =>
      Promise.resolve(fn(tx)),
    ),
  };
  const svc = new OrdersService(
    prisma as never,
    { emitToBranch: jest.fn(), emitToUsers: jest.fn() } as never,
    {} as never,
    {} as never,
    { record: jest.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { svc, prisma, tx };
}

describe('KDS fast flow in updateKotStatus', () => {
  it('with the flag off, NEW -> PREPARING is still refused', async () => {
    const { svc } = setup(false);
    await expect(
      svc.updateKotStatus('b1', 'kot1', 'PREPARING', 'u1'),
    ).rejects.toThrow(/cannot move to preparing/);
  });

  it('with the flag on, NEW -> PREPARING ("Start cooking") succeeds', async () => {
    const { svc, tx } = setup(true);
    const result: unknown = await svc.updateKotStatus(
      'b1',
      'kot1',
      'PREPARING',
      'u1',
    );
    const calls: unknown[] = tx.kot.updateMany.mock.calls;
    expect(calls).toHaveLength(1);
    const arg = (calls[0] as [{ where: unknown; data: { status: string } }])[0];
    expect(arg.where).toEqual({ id: 'kot1', status: 'NEW' });
    expect(arg.data.status).toBe('PREPARING');
    expect(result).toBeDefined();
  });

  it('with the flag on, ACCEPTED -> READY is still refused (only the NEW skip)', async () => {
    const { svc, prisma } = setup(true);
    prisma.kot.findFirst.mockResolvedValue({
      id: 'kot1',
      orderId: 'o1',
      branchId: 'b1',
      status: 'ACCEPTED',
      order: {
        id: 'o1',
        orderNumber: '20261209-0001',
        table: { assignedWaiterId: null, number: '4' },
      },
    });
    await expect(
      svc.updateKotStatus('b1', 'kot1', 'READY', 'u1'),
    ).rejects.toThrow(/cannot move to ready/);
  });
});
