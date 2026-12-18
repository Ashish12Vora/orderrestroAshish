/* eslint-disable @typescript-eslint/no-unsafe-assignment -- hand-built prisma fake */
import { AuditService } from './audit.service';

function buildService() {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({ restaurantId: 'r1' }),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
  };
  const service = new AuditService(prisma as never);
  return { service, prisma };
}

describe('AuditService restaurantId stamping', () => {
  it('stamps the actor restaurant when only userId is given', async () => {
    const { service, prisma } = buildService();
    await service.record({
      userId: 'u1',
      action: 'order.refunded',
      entity: 'Order',
      entityId: 'o1',
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ restaurantId: 'r1' }),
      }),
    );
  });

  it('prefers an explicit restaurantId without a users lookup', async () => {
    const { service, prisma } = buildService();
    await service.record({
      userId: 'u1',
      restaurantId: 'r-explicit',
      action: 'order.refunded',
      entity: 'Order',
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ restaurantId: 'r-explicit' }),
      }),
    );
  });

  it('leaves system rows (no actor) unstamped', async () => {
    const { service, prisma } = buildService();
    await service.record({
      userId: null,
      action: 'order.released_to_kitchen',
      entity: 'Order',
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ restaurantId: null }),
      }),
    );
  });
});

describe('AuditService list scoping', () => {
  it('filters the list by the restaurantId column, not the user join', async () => {
    const { service, prisma } = buildService();
    await service.list('r9', {
      page: 1,
      pageSize: 20,
    });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ restaurantId: 'r9' }),
      }),
    );
    const [arg] = prisma.auditLog.findMany.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    expect(arg.where.user).toBeUndefined();
  });

  it('filters entities by the restaurantId column', async () => {
    const { service, prisma } = buildService();
    await service.listEntities('r9');
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { restaurantId: 'r9' } }),
    );
  });
});
