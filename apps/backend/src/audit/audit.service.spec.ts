import { AuditService } from './audit.service';

/**
 * BSI-BUGHUNT-2026-12-19 (Medium): AuditLog pins the tenant in a
 * denormalized restaurantId captured at write time, so entries survive the
 * actor's account deletion (userId is onDelete: SetNull) with scoping
 * intact. list() matches the pin first and falls back to the user join for
 * legacy rows.
 */

const makePrisma = () => ({
  user: {
    findUnique: ({ where }: { where: { id: string } }) =>
      Promise.resolve(
        where.id === 'u1' ? { restaurantId: 'r-owner' } : null,
      ),
  },
  auditLog: {
    create: jest.fn().mockResolvedValue({}),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
  },
});

describe('AuditService tenant pin (BSI-BUGHUNT-2026-12-19 Medium)', () => {
  it('stores the explicitly passed restaurantId', async () => {
    const prisma = makePrisma();
    const svc = new AuditService(prisma as never);
    await svc.record({
      userId: 'u1',
      restaurantId: 'r-explicit',
      action: 'x',
      entity: 'E',
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ restaurantId: 'r-explicit' }),
    });
  });

  it('resolves restaurantId from the actor when not passed', async () => {
    const prisma = makePrisma();
    const svc = new AuditService(prisma as never);
    await svc.record({ userId: 'u1', action: 'x', entity: 'E' });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ restaurantId: 'r-owner' }),
    });
  });

  it('still writes the entry when the actor is unknown (audit never blocks)', async () => {
    const prisma = makePrisma();
    const svc = new AuditService(prisma as never);
    await svc.record({ userId: 'gone', action: 'x', entity: 'E' });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ restaurantId: null }),
    });
  });

  it('list() matches the pinned column OR the legacy user join', async () => {
    const prisma = makePrisma();
    const svc = new AuditService(prisma as never);
    await svc.list('r1', {
      page: 1,
      pageSize: 20,
    } as never);
    const where = prisma.auditLog.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { restaurantId: 'r1' },
      { restaurantId: null, user: { restaurantId: 'r1' } },
    ]);
  });
});
