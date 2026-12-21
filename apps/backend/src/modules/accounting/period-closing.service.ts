import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PeriodCloseDto } from '@nodedr-restaurant/types';
import { Prisma } from '@prisma/client';
import { localDate } from '../../common/time';
import { BranchTimeService } from '../../common/services/branch-time.service';
import { PrismaService } from '../../prisma/prisma.service';
import { round2 } from './accounting.calc';
import { AccountingService } from './accounting.service';
import { assertFullyElapsed, periodBounds } from './period-dates';

const dayStart = (d: string) => new Date(`${d}T00:00:00.000Z`);

/**
 * Month and year closing. Closing freezes a copy of the profit-and-loss
 * figures and, until reopened, refuses changes dated inside the period (see
 * assertDateOpen). Whoever holds accounting.close - owners and administrators
 * always do - can close and reopen; every reopening records who and why.
 */
@Injectable()
export class PeriodClosingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly time: BranchTimeService,
    private readonly accounting: AccountingService,
  ) {}

  list(branchId: string) {
    return this.prisma.periodClosing.findMany({
      where: { branchId },
      orderBy: [{ periodStart: 'desc' }, { kind: 'desc' }],
      take: 200,
    });
  }

  private async pendingExpenses(branchId: string, start: string, end: string) {
    return this.prisma.expense.count({
      where: {
        branchId,
        status: 'PENDING',
        spentOn: { gte: dayStart(start), lte: dayStart(end) },
      },
    });
  }

  private async snapshot(branchId: string, start: string, end: string) {
    const range = { gte: dayStart(start), lte: dayStart(end) };
    const [pl, closings, moves] = await Promise.all([
      this.accounting.profitAndLoss(branchId, start, end),
      this.prisma.cashClosing.aggregate({
        where: { branchId, businessDate: range },
        _sum: { variance: true },
        _count: { _all: true },
      }),
      this.prisma.cashMovement.groupBy({
        by: ['direction'],
        where: { branchId, voidedAt: null, businessDate: range },
        _sum: { amount: true },
      }),
    ]);
    const sum = (d: 'IN' | 'OUT') =>
      round2(Number(moves.find((m) => m.direction === d)?._sum.amount ?? 0));
    return {
      profitAndLoss: pl,
      cashClosings: {
        days: closings._count._all,
        totalVariance: round2(Number(closings._sum.variance ?? 0)),
      },
      cashMovements: { in: sum('IN'), out: sum('OUT') },
      capturedAt: new Date().toISOString(),
    };
  }

  /** What closing would freeze, and anything that should be settled first. */
  async preview(branchId: string, kind: 'MONTH' | 'YEAR', periodStart: string) {
    const { start, end } = periodBounds(kind, periodStart);
    const [snapshot, pending] = await Promise.all([
      this.snapshot(branchId, start, end),
      this.pendingExpenses(branchId, start, end),
    ]);
    return { kind, start, end, pendingExpenses: pending, snapshot };
  }

  async close(branchId: string, userId: string, dto: PeriodCloseDto) {
    const { start, end } = periodBounds(dto.kind, dto.periodStart);
    const today = localDate(new Date(), await this.time.tzForBranch(branchId));
    assertFullyElapsed(end, today);
    const pending = await this.pendingExpenses(branchId, start, end);
    if (pending > 0)
      throw new BadRequestException(
        `${pending} expense${pending === 1 ? ' is' : 's are'} still waiting for approval in this period. Approve or reject ${pending === 1 ? 'it' : 'them'} first.`,
      );
    const existing = await this.prisma.periodClosing.findUnique({
      where: {
        branchId_kind_periodStart: {
          branchId,
          kind: dto.kind,
          periodStart: dayStart(start),
        },
      },
    });
    if (existing?.status === 'LOCKED')
      throw new ConflictException('That period is already closed');
    const snapshot = (await this.snapshot(
      branchId,
      start,
      end,
    )) as unknown as Prisma.InputJsonValue;
    try {
      if (existing) {
        // Closing again after a reopening: refresh the figures, keep the history.
        const done = await this.prisma.periodClosing.updateMany({
          where: { id: existing.id, status: 'REOPENED' },
          data: {
            status: 'LOCKED',
            snapshot,
            note: dto.note || null,
            closedById: userId,
            closedAt: new Date(),
          },
        });
        if (done.count === 0)
          throw new ConflictException('That period is already closed');
        return this.prisma.periodClosing.findUniqueOrThrow({
          where: { id: existing.id },
        });
      }
      return await this.prisma.periodClosing.create({
        data: {
          branchId,
          kind: dto.kind,
          periodStart: dayStart(start),
          periodEnd: dayStart(end),
          snapshot,
          note: dto.note || null,
          closedById: userId,
        },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException('That period is already closed');
      throw e;
    }
  }

  async reopen(branchId: string, id: string, userId: string, reason: string) {
    const row = await this.prisma.periodClosing.findFirst({
      where: { id, branchId },
    });
    if (!row) throw new NotFoundException('Closing not found');
    const done = await this.prisma.periodClosing.updateMany({
      where: { id, branchId, status: 'LOCKED' },
      data: {
        status: 'REOPENED',
        reopenedById: userId,
        reopenedAt: new Date(),
        reopenReason: reason,
        reopenCount: { increment: 1 },
      },
    });
    if (done.count === 0)
      throw new ConflictException('That period is already open');
    return this.prisma.periodClosing.findUniqueOrThrow({ where: { id } });
  }
}
