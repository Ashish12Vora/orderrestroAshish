import { ConflictException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

const toDate = (d: string | Date) =>
  typeof d === 'string' ? new Date(`${d.slice(0, 10)}T00:00:00.000Z`) : d;

/**
 * Throws when the calendar date falls inside a month or year that has been
 * signed off and not reopened. Call it before adding, changing or removing
 * anything dated in the books.
 */
export async function assertDateOpen(
  db: Db,
  branchId: string,
  date: string | Date,
): Promise<void> {
  const day = toDate(date);
  const lock = await db.periodClosing.findFirst({
    where: {
      branchId,
      status: 'LOCKED',
      periodStart: { lte: day },
      periodEnd: { gte: day },
    },
    select: { kind: true, periodStart: true, periodEnd: true },
  });
  if (!lock) return;
  const range = `${lock.periodStart.toISOString().slice(0, 10)} to ${lock.periodEnd.toISOString().slice(0, 10)}`;
  throw new ConflictException(
    `${day.toISOString().slice(0, 10)} is in a closed ${lock.kind === 'YEAR' ? 'year' : 'month'} (${range}). Ask someone who can reopen it first.`,
  );
}
