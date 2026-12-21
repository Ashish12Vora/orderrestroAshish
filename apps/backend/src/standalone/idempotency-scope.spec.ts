/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- hand-built Prisma fakes */
import { StandaloneBooksService } from './standalone-books.service';

function make() {
  const prisma: any = {
    refund: { findFirst: jest.fn().mockResolvedValue({ id: 'r1', amount: 5 }) },
    expense: { findFirst: jest.fn().mockResolvedValue({ id: 'e1' }) },
  };
  const svc: any = Object.create(StandaloneBooksService.prototype);
  svc.prisma = prisma;
  return { svc, prisma };
}

describe('phone idempotency lookups are scoped to the caller branch', () => {
  it('refund replay only matches refunds of this branch', async () => {
    const { svc, prisma } = make();
    const out = await svc.refund({ id: 'u1' }, 'b1', { idempotencyKey: 'k1' });
    expect(out).toEqual({ status: 'duplicate', refundId: 'r1' });
    expect(prisma.refund.findFirst.mock.calls[0][0].where).toEqual({
      clientRequestId: 'k1',
      order: { branchId: 'b1' },
    });
  });

  it('expense replay only matches expenses of this branch', async () => {
    const { svc, prisma } = make();
    const out = await svc.expense({ id: 'u1' }, 'b1', { idempotencyKey: 'k2' });
    expect(out).toEqual({ status: 'duplicate', expenseId: 'e1' });
    expect(prisma.expense.findFirst.mock.calls[0][0].where).toEqual({
      clientRequestId: 'k2',
      branchId: 'b1',
    });
  });
});
