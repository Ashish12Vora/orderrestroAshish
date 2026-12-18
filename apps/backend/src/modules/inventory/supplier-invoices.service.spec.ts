import { SupplierInvoicesService } from './supplier-invoices.service';

describe('SupplierInvoicesService.listInvoices', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      supplierInvoice: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new SupplierInvoicesService(prisma as never);
    await svc.listInvoices('b1');
    expect(prisma.supplierInvoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
