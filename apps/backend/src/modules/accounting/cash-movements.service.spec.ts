/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await -- hand-built Prisma fakes */
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { expectedCash } from './accounting.calc';
import {
  CashMovementsService,
  cashMovementsNet,
} from './cash-movements.service';

function setup(
  over: { locked?: boolean; dayClosed?: boolean; row?: unknown } = {},
) {
  const prisma: any = {
    periodClosing: {
      findFirst: jest.fn().mockResolvedValue(
        over.locked
          ? {
              kind: 'MONTH',
              periodStart: new Date('2026-03-01T00:00:00Z'),
              periodEnd: new Date('2026-03-31T00:00:00Z'),
            }
          : null,
      ),
    },
    cashClosing: {
      findUnique: jest
        .fn()
        .mockResolvedValue(over.dayClosed ? { id: 'c1' } : null),
    },
    cashMovement: {
      create: jest.fn(async ({ data }: any) => ({ id: 'm1', ...data })),
      findFirst: jest.fn().mockResolvedValue(over.row ?? null),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'm1' }),
      groupBy: jest.fn(),
    },
  };
  return { svc: new CashMovementsService(prisma), prisma };
}

const dto = {
  businessDate: '2026-03-10',
  direction: 'OUT' as const,
  amount: 50,
  reason: 'SAFE_DROP' as const,
};

describe('cash movements', () => {
  it('records an entry for an open day', async () => {
    const { svc, prisma } = setup();
    await svc.create('b1', 'u1', dto);
    expect(prisma.cashMovement.create.mock.calls[0][0].data).toMatchObject({
      branchId: 'b1',
      direction: 'OUT',
      amount: 50,
      createdById: 'u1',
    });
  });

  it('refuses a date inside a closed month', async () => {
    const { svc, prisma } = setup({ locked: true });
    await expect(svc.create('b1', 'u1', dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.cashMovement.create).not.toHaveBeenCalled();
  });

  it('refuses a day whose cash was already counted', async () => {
    const { svc } = setup({ dayClosed: true });
    await expect(svc.create('b1', 'u1', dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('cancels with a reason instead of deleting', async () => {
    const { svc, prisma } = setup({
      row: {
        id: 'm1',
        voidedAt: null,
        businessDate: new Date('2026-03-10T00:00:00Z'),
      },
    });
    await svc.void('b1', 'm1', 'u2', 'Typed wrong amount');
    expect(prisma.cashMovement.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'm1', branchId: 'b1', voidedAt: null },
      data: { voidedById: 'u2', voidReason: 'Typed wrong amount' },
    });
  });

  it('will not cancel twice or cancel another branch’s entry', async () => {
    const a = setup({
      row: { id: 'm1', voidedAt: new Date(), businessDate: new Date() },
    });
    await expect(a.svc.void('b1', 'm1', 'u', 'why')).rejects.toBeInstanceOf(
      ConflictException,
    );
    const b = setup();
    await expect(b.svc.void('b1', 'zz', 'u', 'why')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('nets money in against money out, ignoring cancelled entries', async () => {
    const { prisma } = setup();
    prisma.cashMovement.groupBy.mockResolvedValue([
      { direction: 'IN', _sum: { amount: 200.5 } },
      { direction: 'OUT', _sum: { amount: 75.25 } },
    ]);
    await expect(cashMovementsNet(prisma, 'b1', '2026-03-10')).resolves.toBe(
      125.25,
    );
    expect(
      prisma.cashMovement.groupBy.mock.calls[0][0].where.voidedAt,
    ).toBeNull();
  });

  it('moves the day’s expected cash', () => {
    expect(expectedCash(100, 500, 20, 30)).toBe(550);
    expect(expectedCash(100, 500, 20, 30, 125.25)).toBe(675.25);
    expect(expectedCash(100, 500, 20, 30, -80)).toBe(470);
  });
});
