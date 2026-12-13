import { RolesService } from './roles.service';

describe('RolesService list cap', () => {
  it('caps roles at 500 rows', async () => {
    const prisma = {
      role: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new RolesService(prisma as never, {} as never);
    await service.list('r1');
    expect(prisma.role.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
