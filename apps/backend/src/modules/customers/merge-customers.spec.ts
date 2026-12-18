/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return -- hand-built Prisma fake */
import { Prisma } from '@prisma/client';
import { CustomersService } from './customers.service';

const dec = (v: number) => new Prisma.Decimal(v);
const REFERRAL_CREATED_AT = new Date('2026-01-15T10:00:00.000Z');

function build(
  opts: {
    survivorReferral?: boolean;
    paidBeforeReferral?: boolean;
    survivorReferralCode?: string;
  } = {},
) {
  const survivor: any = {
    id: 's1',
    branchId: 'b1',
    name: 'Asha',
    phone: null,
    email: null,
    address: null,
    pincode: null,
    status: 'ACTIVE',
    birthday: null,
    anniversary: null,
    allergies: 'Peanuts',
    notes: null,
    referralCode: opts.survivorReferralCode ?? null,
    marketingOptOut: false,
    loyaltyPoints: 100,
    walletBalance: dec(50),
  };
  const duplicate: any = {
    id: 'd1',
    branchId: 'b1',
    name: 'Asha R',
    phone: '+919876543210',
    email: 'a@example.com',
    address: '12 MG Road',
    pincode: '700001',
    status: 'ACTIVE',
    birthday: null,
    anniversary: null,
    allergies: 'Dairy',
    notes: 'Duplicate entry',
    referralCode: 'DUPE1',
    marketingOptOut: true,
    loyaltyPoints: 40,
    walletBalance: dec(25.5),
  };
  const rows = [survivor, duplicate];

  const updateMany = jest.fn(async () => ({ count: 1 }));
  const tx: any = {
    $queryRaw: jest.fn(async () => []),
    customer: {
      findMany: jest.fn(async () => rows),
      update: jest.fn(async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
    customerAddress: {
      findFirst: jest.fn(async () => ({ id: 'addr-default' })),
      findMany: jest.fn(async () => [{ id: 'addr-d1' }]),
      updateMany,
    },
    order: {
      updateMany,
      findFirst: jest.fn(async () =>
        opts.paidBeforeReferral ? { id: 'o-paid-before' } : null,
      ),
    },
    giftCard: { updateMany },
    pointsLedger: { updateMany },
    referral: {
      updateMany,
      deleteMany: jest.fn(async () => ({ count: 1 })),
      findFirst: jest.fn(async ({ where }: any) => {
        if (where.referredId === 's1')
          return opts.survivorReferral
            ? { id: 'rS', createdAt: REFERRAL_CREATED_AT }
            : null;
        if (where.referredId === 'd1')
          return { id: 'rD', createdAt: REFERRAL_CREATED_AT };
        return null;
      }),
      update: jest.fn(async () => ({})),
      delete: jest.fn(async () => ({})),
    },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  const prisma: any = {
    $transaction: jest.fn(async (fn: any) => fn(tx)),
    customer: {
      findFirst: jest.fn(
        async ({ where }: any) =>
          rows.find(
            (r) => r.id === where.id && r.branchId === where.branchId,
          ) ?? null,
      ),
    },
  };
  const svc = new CustomersService(prisma);
  return { svc, survivor, duplicate, tx };
}

describe('CustomersService.mergeCustomers', () => {
  it('combines balances, fills gaps, moves history and retires the duplicate', async () => {
    const { svc, survivor, duplicate, tx } = build();
    const merged: any = await svc.mergeCustomers('b1', 'staff-1', {
      survivorId: 's1',
      duplicateId: 'd1',
    });

    expect(survivor.loyaltyPoints).toBe(140);
    expect(Number(survivor.walletBalance)).toBe(75.5);
    expect(survivor.allergies).toBe('Peanuts · Dairy');
    expect(survivor.marketingOptOut).toBe(true);
    expect(survivor.phone).toBe('+919876543210');
    expect(survivor.email).toBe('a@example.com');
    expect(survivor.referralCode).toBe('DUPE1');
    expect(merged.id).toBe('s1');

    for (const model of [
      'order',
      'giftCard',
      'pointsLedger',
      'customerAddress',
    ] as const) {
      expect(tx[model].updateMany).toHaveBeenCalledWith({
        where: { customerId: 'd1' },
        data: { customerId: 's1' },
      });
    }
    expect(tx.referral.updateMany).toHaveBeenCalledWith({
      where: { referrerId: 'd1' },
      data: { referrerId: 's1' },
    });
    // Survivor had a default address, so moved ones are demoted.
    expect(tx.customerAddress.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['addr-d1'] } },
      data: { isDefault: false },
    });
    // Duplicate's referral moves when the survivor has none.
    expect(tx.referral.update).toHaveBeenCalledWith({
      where: { id: 'rD' },
      data: { referredId: 's1' },
    });
    // Eligibility recheck before moving: no PAID order billed before the
    // referral was created, so the move above is allowed.
    expect(tx.order.findFirst).toHaveBeenCalledWith({
      where: {
        customerId: 's1',
        status: 'PAID',
        billedAt: { lt: REFERRAL_CREATED_AT },
      },
      select: { id: true },
    });
    expect(tx.referral.findFirst).toHaveBeenCalledWith({
      where: { referredId: 'd1' },
      select: { id: true, createdAt: true },
    });

    expect(duplicate.status).toBe('INACTIVE');
    expect(duplicate.phone).toBeNull();
    expect(duplicate.email).toBeNull();
    expect(duplicate.referralCode).toBeNull();
    expect(duplicate.name).toBe('Asha R (merged)');
    // Retired balances are zeroed so they cannot be spent a second time.
    expect(duplicate.loyaltyPoints).toBe(0);
    expect(Number(duplicate.walletBalance)).toBe(0);
    expect(tx.customer.update).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: expect.objectContaining({
        status: 'INACTIVE',
        loyaltyPoints: 0,
        walletBalance: 0,
      }),
    });

    // Referral code is cleared from the duplicate before the survivor
    // update assigns it (unique constraint would otherwise roll back).
    const updateCalls = tx.customer.update.mock.calls;
    const clearCodeIndex = updateCalls.findIndex(
      ([arg]: any) =>
        arg.where.id === 'd1' &&
        arg.data.referralCode === null &&
        !('status' in arg.data),
    );
    const survivorUpdateIndex = updateCalls.findIndex(
      ([arg]: any) => arg.where.id === 's1',
    );
    expect(clearCodeIndex).toBeGreaterThanOrEqual(0);
    expect(survivorUpdateIndex).toBeGreaterThan(clearCodeIndex);
    expect(
      tx.customer.update.mock.invocationCallOrder[clearCodeIndex],
    ).toBeLessThan(
      tx.customer.update.mock.invocationCallOrder[survivorUpdateIndex],
    );

    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'staff-1',
        action: 'customer.merged',
        entityId: 's1',
        metadata: expect.objectContaining({ mergedFromId: 'd1' }),
      }),
    });
  });

  it('drops the duplicate referred-row when the survivor already has one', async () => {
    const { svc, tx } = build({ survivorReferral: true });
    await svc.mergeCustomers('b1', 'staff-1', {
      survivorId: 's1',
      duplicateId: 'd1',
    });
    expect(tx.referral.delete).toHaveBeenCalledWith({ where: { id: 'rD' } });
    expect(tx.referral.update).not.toHaveBeenCalled();
  });

  it('deletes referrals directly between the pair before remapping referrals', async () => {
    const { svc, tx } = build();
    await svc.mergeCustomers('b1', 'staff-1', {
      survivorId: 's1',
      duplicateId: 'd1',
    });
    expect(tx.referral.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { referrerId: 'd1', referredId: 's1' },
          { referrerId: 's1', referredId: 'd1' },
        ],
      },
    });
    // Pair deletion must run before referrer remapping, otherwise it
    // would collapse into a self-referral on the survivor. (updateMany
    // is a shared fake, so locate the referrer-remap call specifically.)
    const referralRemapIndex = tx.referral.updateMany.mock.calls.findIndex(
      ([arg]: any) => arg.where?.referrerId === 'd1',
    );
    expect(referralRemapIndex).toBeGreaterThanOrEqual(0);
    expect(tx.referral.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.referral.updateMany.mock.invocationCallOrder[referralRemapIndex],
    );
  });

  it('deletes the duplicate referral instead of moving it when the survivor already paid before it', async () => {
    const { svc, tx } = build({ paidBeforeReferral: true });
    await svc.mergeCustomers('b1', 'staff-1', {
      survivorId: 's1',
      duplicateId: 'd1',
    });
    expect(tx.order.findFirst).toHaveBeenCalledWith({
      where: {
        customerId: 's1',
        status: 'PAID',
        billedAt: { lt: REFERRAL_CREATED_AT },
      },
      select: { id: true },
    });
    expect(tx.referral.delete).toHaveBeenCalledWith({
      where: { id: 'rD' },
    });
    expect(tx.referral.update).not.toHaveBeenCalled();
  });

  it('keeps the survivor referral code without a preliminary clear when it already has one', async () => {
    const { svc, survivor, duplicate, tx } = build({
      survivorReferralCode: 'SURV1',
    });
    await svc.mergeCustomers('b1', 'staff-1', {
      survivorId: 's1',
      duplicateId: 'd1',
    });
    expect(survivor.referralCode).toBe('SURV1');
    expect(duplicate.referralCode).toBeNull();
    const preliminaryClear = tx.customer.update.mock.calls.some(
      ([arg]: any) =>
        arg.where.id === 'd1' &&
        arg.data.referralCode === null &&
        !('status' in arg.data),
    );
    expect(preliminaryClear).toBe(false);
  });

  it('refuses merging a profile into itself', async () => {
    const { svc } = build();
    await expect(
      svc.mergeCustomers('b1', 'staff-1', {
        survivorId: 's1',
        duplicateId: 's1',
      }),
    ).rejects.toThrow(/two different profiles/);
  });
});
