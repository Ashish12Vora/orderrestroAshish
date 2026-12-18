import { SupplierQuotationsService } from './supplier-quotations.service';

describe('SupplierQuotationsService.listQuotations', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      supplierQuotation: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new SupplierQuotationsService(prisma as never);
    await svc.listQuotations('b1');
    expect(prisma.supplierQuotation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
