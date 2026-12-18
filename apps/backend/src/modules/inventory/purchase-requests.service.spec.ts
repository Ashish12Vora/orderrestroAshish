import { PurchaseRequestsService } from './purchase-requests.service';

describe('PurchaseRequestsService.listPurchaseRequests', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      purchaseRequest: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new PurchaseRequestsService(prisma as never);
    await svc.listPurchaseRequests('b1');
    expect(prisma.purchaseRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
