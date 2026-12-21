/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await -- hand-built Prisma fakes */
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PeriodClosingService } from './period-closing.service';

function setup(
  opts: { today?: string; pending?: number; existing?: unknown } = {},
) {
  const prisma: any = {
    expense: { count: jest.fn().mockResolvedValue(opts.pending ?? 0) },
    cashClosing: {
      aggregate: jest
        .fn()
        .mockResolvedValue({ _sum: { variance: 1.5 }, _count: { _all: 20 } }),
    },
    cashMovement: {
      groupBy: jest.fn().mockResolvedValue([
        { direction: 'IN', _sum: { amount: 100 } },
        { direction: 'OUT', _sum: { amount: 40 } },
      ]),
    },
    periodClosing: {
      findUnique: jest.fn().mockResolvedValue(opts.existing ?? null),
      create: jest.fn(async ({ data }: any) => ({ id: 'p1', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'p1' }),
      findFirst: jest.fn(),
    },
  };
  const time = { tzForBranch: jest.fn().mockResolvedValue('UTC') };
  const accounting = {
    profitAndLoss: jest.fn().mockResolvedValue({ netSales: 1000 }),
  };
  jest
    .useFakeTimers()
    .setSystemTime(new Date(`${opts.today ?? '2026-12-21'}T10:00:00Z`));
  const svc = new PeriodClosingService(
    prisma,
    time as never,
    accounting as never,
  );
  return { svc, prisma, accounting };
}

afterEach(() => jest.useRealTimers());

describe('PeriodClosingService.close', () => {
  it('closes a finished month and freezes the figures', async () => {
    const { svc, prisma, accounting } = setup();
    await svc.close('b1', 'u1', { kind: 'MONTH', periodStart: '2026-11-01' });
    expect(accounting.profitAndLoss).toHaveBeenCalledWith(
      'b1',
      '2026-11-01',
      '2026-11-30',
    );
    const data = prisma.periodClosing.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      branchId: 'b1',
      kind: 'MONTH',
      closedById: 'u1',
    });
    expect(data.periodEnd).toEqual(new Date('2026-11-30T00:00:00.000Z'));
    expect(data.snapshot.profitAndLoss).toEqual({ netSales: 1000 });
    expect(data.snapshot.cashMovements).toEqual({ in: 100, out: 40 });
    expect(data.snapshot.cashClosings).toEqual({
      days: 20,
      totalVariance: 1.5,
    });
  });

  it('closes a finished year', async () => {
    const { svc, prisma } = setup();
    await svc.close('b1', 'u1', { kind: 'YEAR', periodStart: '2025-01-01' });
    expect(prisma.periodClosing.create.mock.calls[0][0].data.periodEnd).toEqual(
      new Date('2025-12-31T00:00:00.000Z'),
    );
  });

  it('refuses the month that is still running', async () => {
    const { svc, prisma } = setup();
    await expect(
      svc.close('b1', 'u1', { kind: 'MONTH', periodStart: '2026-12-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.periodClosing.create).not.toHaveBeenCalled();
  });

  it('refuses while expenses in the period still wait for approval', async () => {
    const { svc, prisma } = setup({ pending: 2 });
    await expect(
      svc.close('b1', 'u1', { kind: 'MONTH', periodStart: '2026-11-01' }),
    ).rejects.toThrow(/2 expenses are still waiting/);
    expect(prisma.periodClosing.create).not.toHaveBeenCalled();
  });

  it('refuses a period that is already closed', async () => {
    const { svc } = setup({ existing: { id: 'p1', status: 'LOCKED' } });
    await expect(
      svc.close('b1', 'u1', { kind: 'MONTH', periodStart: '2026-11-01' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('closing again after a reopening refreshes the same row', async () => {
    const { svc, prisma } = setup({
      existing: { id: 'p1', status: 'REOPENED' },
    });
    await svc.close('b1', 'u2', { kind: 'MONTH', periodStart: '2026-11-01' });
    expect(prisma.periodClosing.create).not.toHaveBeenCalled();
    const call = prisma.periodClosing.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'p1', status: 'REOPENED' });
    expect(call.data).toMatchObject({ status: 'LOCKED', closedById: 'u2' });
  });
});

describe('PeriodClosingService.reopen', () => {
  it('records who reopened it and why, and unlocks it', async () => {
    const { svc, prisma } = setup();
    prisma.periodClosing.findFirst.mockResolvedValue({ id: 'p1' });
    await svc.reopen('b1', 'p1', 'u9', 'Missed supplier invoice');
    const call = prisma.periodClosing.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'p1', branchId: 'b1', status: 'LOCKED' });
    expect(call.data).toMatchObject({
      status: 'REOPENED',
      reopenedById: 'u9',
      reopenReason: 'Missed supplier invoice',
      reopenCount: { increment: 1 },
    });
  });

  it('says not found for another branch’s closing', async () => {
    const { svc, prisma } = setup();
    prisma.periodClosing.findFirst.mockResolvedValue(null);
    await expect(svc.reopen('b1', 'x', 'u9', 'why not')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses to reopen what is already open', async () => {
    const { svc, prisma } = setup();
    prisma.periodClosing.findFirst.mockResolvedValue({ id: 'p1' });
    prisma.periodClosing.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.reopen('b1', 'p1', 'u9', 'again')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
