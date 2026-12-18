import { GoodsReceiptsService } from './goods-receipts.service';

describe('GoodsReceiptsService.listGoodsReceipts', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      goodsReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new GoodsReceiptsService(prisma as never);
    await svc.listGoodsReceipts('b1');
    expect(prisma.goodsReceipt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
