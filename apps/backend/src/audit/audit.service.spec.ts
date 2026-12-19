import { AuditService } from './audit.service';

/**
 * BSI-BUGHUNT-2026-12-19 (Medium): AuditLog pins the tenant in a
 * denormalized restaurantId captured at write time, so entries survive the
 * actor's account deletion (userId is onDelete: SetNull) with scoping
 * intact. list() matches the pin first and falls back to the user join for
 * legacy rows.
 */

interface CreateArgs {
  data: { restaurantId?: string | null; userId?: string | null };
}

interface FindManyArgs {
  where: { OR?: unknown[] };
}

const created: CreateArgs[] = [];
const findManyArgs: FindManyArgs[] = [];

const makePrisma = () => {
  created.length = 0;
  findManyArgs.length = 0;
  return {
    user: {
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === 'u1' ? { restaurantId: 'r-owner' } : null),
    },
    auditLog: {
      create: (args: CreateArgs) => {
        created.push(args);
        return Promise.resolve({});
      },
      findMany: (args: FindManyArgs) => {
        findManyArgs.push(args);
        return Promise.resolve([]);
      },
      count: () => Promise.resolve(0),
    },
  };
};

describe('AuditService tenant pin (BSI-BUGHUNT-2026-12-19 Medium)', () => {
  it('stores the explicitly passed restaurantId', async () => {
    const svc = new AuditService(makePrisma() as never);
    await svc.record({
      userId: 'u1',
      restaurantId: 'r-explicit',
      action: 'x',
      entity: 'E',
    });
    expect(created).toHaveLength(1);
    expect(created[0]?.data.restaurantId).toBe('r-explicit');
  });

  it('resolves restaurantId from the actor when not passed', async () => {
    const svc = new AuditService(makePrisma() as never);
    await svc.record({ userId: 'u1', action: 'x', entity: 'E' });
    expect(created[0]?.data.restaurantId).toBe('r-owner');
  });

  it('still writes the entry when the actor is unknown (audit never blocks)', async () => {
    const svc = new AuditService(makePrisma() as never);
    await svc.record({ userId: 'gone', action: 'x', entity: 'E' });
    expect(created[0]?.data.restaurantId).toBeNull();
  });

  it('list() matches the pinned column OR the legacy user join', async () => {
    const svc = new AuditService(makePrisma() as never);
    await svc.list('r1', {
      page: 1,
      pageSize: 20,
    });
    expect(findManyArgs[0]?.where.OR).toEqual([
      { restaurantId: 'r1' },
      { restaurantId: null, user: { restaurantId: 'r1' } },
    ]);
  });
});
