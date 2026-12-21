import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CashMovementDto } from '@nodedr-restaurant/types';
import type { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { round2 } from './accounting.calc';
import { assertDateOpen } from './period-lock';

type Db = PrismaClient | Prisma.TransactionClient;

const dayStart = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dayAfter = (d: string) => new Date(dayStart(d).getTime() + 86_400_000);

/**
 * Net no-sale cash for one business day: money put in minus money taken out,
 * ignoring cancelled entries. Used by the day-close preview.
 */
export async function cashMovementsNet(
  db: Db,
  branchId: string,
  date: string,
): Promise<number> {
  const rows = await db.cashMovement.groupBy({
    by: ['direction'],
    where: { branchId, businessDate: dayStart(date), voidedAt: null },
    _sum: { amount: true },
  });
  let net = 0;
  for (const r of rows) {
    const sum = Number(r._sum.amount ?? 0);
    net += r.direction === 'IN' ? sum : -sum;
  }
  return round2(net);
}

@Injectable()
export class CashMovementsService {
  constructor(private readonly prisma: PrismaService) {}

  list(branchId: string, from: string, to: string) {
    return this.prisma.cashMovement.findMany({
      where: {
        branchId,
        businessDate: { gte: dayStart(from), lt: dayAfter(to) },
      },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
  }

  /** A day whose cash has been counted and closed cannot take new entries. */
  private async assertCashDayOpen(branchId: string, date: Date) {
    const closed = await this.prisma.cashClosing.findUnique({
      where: { branchId_businessDate: { branchId, businessDate: date } },
      select: { id: true },
    });
    if (closed)
      throw new BadRequestException(
        'That day is already closed - the cash count includes its movements',
      );
  }

  async create(branchId: string, userId: string, dto: CashMovementDto) {
    await assertDateOpen(this.prisma, branchId, dto.businessDate);
    await this.assertCashDayOpen(branchId, dayStart(dto.businessDate));
    return this.prisma.cashMovement.create({
      data: {
        branchId,
        businessDate: dayStart(dto.businessDate),
        direction: dto.direction,
        amount: dto.amount,
        reason: dto.reason,
        note: dto.note || null,
        createdById: userId,
      },
    });
  }

  /** Cancel an entry made by mistake. The row stays, with who and why. */
  async void(branchId: string, id: string, userId: string, reason: string) {
    const row = await this.prisma.cashMovement.findFirst({
      where: { id, branchId },
    });
    if (!row) throw new NotFoundException('Cash entry not found');
    if (row.voidedAt) throw new ConflictException('Already cancelled');
    await assertDateOpen(this.prisma, branchId, row.businessDate);
    await this.assertCashDayOpen(branchId, row.businessDate);
    const done = await this.prisma.cashMovement.updateMany({
      where: { id, branchId, voidedAt: null },
      data: { voidedAt: new Date(), voidedById: userId, voidReason: reason },
    });
    if (done.count === 0) throw new ConflictException('Already cancelled');
    return this.prisma.cashMovement.findUniqueOrThrow({ where: { id } });
  }
}
