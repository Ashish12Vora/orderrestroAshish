import { RecipesService } from './recipes.service';

describe('RecipesService.list cap', () => {
  it('caps saved recipes at 500 rows', async () => {
    const prisma = {
      productRecipe: { findMany: jest.fn().mockResolvedValue([]) },
      menuItem: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new RecipesService(prisma as never, {} as never);
    await service.list('b1');
    expect(prisma.productRecipe.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
