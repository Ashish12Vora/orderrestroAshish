import { InventoryService } from './inventory.service';

function buildService() {
  const prisma = {
    ingredient: { findMany: jest.fn().mockResolvedValue([]) },
    supplier: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new InventoryService(prisma as never, {} as never);
  return { service, prisma };
}

describe('InventoryService list caps', () => {
  it('caps ingredients at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listIngredients('b1');
    expect(prisma.ingredient.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps suppliers at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listSuppliers('b1');
    expect(prisma.supplier.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
