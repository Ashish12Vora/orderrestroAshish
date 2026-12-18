import { MenuService } from './menu.service';

function buildService() {
  const prisma = {
    menuCategory: { findMany: jest.fn().mockResolvedValue([]) },
    kitchenStation: { findMany: jest.fn().mockResolvedValue([]) },
    branchCourse: { findMany: jest.fn().mockResolvedValue([]) },
    menuItem: { findMany: jest.fn().mockResolvedValue([]) },
    modifierGroup: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new MenuService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, prisma };
}

describe('MenuService list caps', () => {
  it('caps categories at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listCategories('b1');
    expect(prisma.menuCategory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps stations at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listStations('b1');
    expect(prisma.kitchenStation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps courses at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listCourses('b1');
    expect(prisma.branchCourse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps items at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listItems('b1');
    expect(prisma.menuItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps modifier groups at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listModifierGroups('b1');
    expect(prisma.modifierGroup.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
