import { StockService } from './stock.service';

describe('StockService.listBatches', () => {
  it('caps the per-ingredient list at 500 newest rows', async () => {
    const prisma = {
      stockBatch: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new StockService(prisma as never);
    await svc.listBatches('b1', 'ing1');
    expect(prisma.stockBatch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
