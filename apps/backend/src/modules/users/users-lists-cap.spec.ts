import { UsersService } from './users.service';

function buildService() {
  const prisma = {
    user: { findMany: jest.fn().mockResolvedValue([]) },
    role: { findMany: jest.fn().mockResolvedValue([]) },
    department: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new UsersService(prisma as never, {} as never);
  return { service, prisma };
}

describe('UsersService list caps', () => {
  it('caps users at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.list('r1');
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps the role picker list at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listRoles('r1');
    expect(prisma.role.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps departments at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listDepartments('r1');
    expect(prisma.department.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
