import { PurchaseOrdersService } from './purchase-orders.service';

describe('PurchaseOrdersService.listPurchaseOrders', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      purchaseOrder: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new PurchaseOrdersService(prisma as never);
    await svc.listPurchaseOrders('b1');
    expect(prisma.purchaseOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
