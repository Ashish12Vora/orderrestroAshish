/* eslint-disable @typescript-eslint/require-await -- hand-built Prisma fakes */
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment -- hand-built fakes */
// Segregation-of-duties guards in procurement. Each of these was a real
// finding: one inventory.manage holder could raise and approve spend, or enter
// and accept a supplier quotation, without a second person involved.

import { BadRequestException } from '@nestjs/common';
import { PurchaseRequestsService } from './purchase-requests.service';
import { SupplierQuotationsService } from './supplier-quotations.service';

function prisma(over: Record<string, unknown> = {}) {
  return {
    purchaseRequest: {
      findFirst: jest.fn(),
      update: jest.fn(async () => ({})),
    },
    supplierQuotation: {
      findFirst: jest.fn(),
      update: jest.fn(async () => ({})),
    },
    ...over,
  } as never;
}

describe('purchase request approval — segregation of duties', () => {
  it('refuses to let the requester approve their own request', async () => {
    const p = prisma();
    (p as any).purchaseRequest.findFirst.mockResolvedValue({
      id: 'pr1',
      branchId: 'b1',
      status: 'PENDING_APPROVAL',
      requestedById: 'u1',
    });
    const svc = new PurchaseRequestsService(p);
    await expect(
      svc.updateStatus('b1', 'pr1', 'u1', 'APPROVED'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((p as any).purchaseRequest.update).not.toHaveBeenCalled();
  });

  it('lets a different user approve it and stamps the approver', async () => {
    const p = prisma();
    (p as any).purchaseRequest.findFirst.mockResolvedValue({
      id: 'pr1',
      branchId: 'b1',
      status: 'PENDING_APPROVAL',
      requestedById: 'u1',
    });
    const svc = new PurchaseRequestsService(p);
    await svc.updateStatus('b1', 'pr1', 'u2', 'APPROVED');
    expect((p as any).purchaseRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pr1' },
        data: expect.objectContaining({
          status: 'APPROVED',
          approvedById: 'u2',
        }),
      }),
    );
  });

  it('does not block a non-approval transition by the requester', async () => {
    const p = prisma();
    (p as any).purchaseRequest.findFirst.mockResolvedValue({
      id: 'pr1',
      branchId: 'b1',
      status: 'DRAFT',
      requestedById: 'u1',
    });
    const svc = new PurchaseRequestsService(p);
    // DRAFT -> PENDING_APPROVAL is the requester's own step, not an approval.
    await expect(
      svc.updateStatus('b1', 'pr1', 'u1', 'PENDING_APPROVAL'),
    ).resolves.toBeDefined();
  });
});

describe('supplier quotation acceptance — segregation of duties', () => {
  it('refuses to let the creator accept their own quotation', async () => {
    const p = prisma();
    (p as any).supplierQuotation.findFirst.mockResolvedValue({
      id: 'q1',
      branchId: 'b1',
      status: 'RECEIVED',
      createdById: 'u1',
    });
    const svc = new SupplierQuotationsService(p);
    await expect(
      svc.updateStatus('b1', 'q1', 'ACCEPTED', 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((p as any).supplierQuotation.update).not.toHaveBeenCalled();
  });

  it('lets a different user accept it', async () => {
    const p = prisma();
    (p as any).supplierQuotation.findFirst.mockResolvedValue({
      id: 'q1',
      branchId: 'b1',
      status: 'RECEIVED',
      createdById: 'u1',
    });
    const svc = new SupplierQuotationsService(p);
    await svc.updateStatus('b1', 'q1', 'ACCEPTED', 'u2');
    expect((p as any).supplierQuotation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'ACCEPTED' }),
      }),
    );
  });

  it('does not block REJECTED by the creator', async () => {
    const p = prisma();
    (p as any).supplierQuotation.findFirst.mockResolvedValue({
      id: 'q1',
      branchId: 'b1',
      status: 'RECEIVED',
      createdById: 'u1',
    });
    const svc = new SupplierQuotationsService(p);
    await expect(
      svc.updateStatus('b1', 'q1', 'REJECTED', 'u1'),
    ).resolves.toBeDefined();
  });
});
