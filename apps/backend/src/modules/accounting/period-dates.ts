import { BadRequestException } from '@nestjs/common';

export type PeriodKindName = 'MONTH' | 'YEAR';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The first and last calendar day of a period. A month must start on the 1st,
 * a year on 1 January, so two closings can never overlap partially.
 */
export function periodBounds(
  kind: PeriodKindName,
  periodStart: string,
): { start: string; end: string } {
  const m = DATE.exec(periodStart);
  if (!m) throw new BadRequestException('Use a date like 2026-03-01');
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d !== 1)
    throw new BadRequestException(
      kind === 'MONTH'
        ? 'A month starts on the 1st'
        : 'A year starts on 1 January',
    );
  if (kind === 'YEAR') {
    if (mo !== 1) throw new BadRequestException('A year starts on 1 January');
    return { start: periodStart, end: iso(new Date(Date.UTC(y, 12, 0))) };
  }
  return { start: periodStart, end: iso(new Date(Date.UTC(y, mo, 0))) };
}

/** A period can only be closed once its last day is in the past (branch-local). */
export function assertFullyElapsed(end: string, today: string): void {
  if (end >= today)
    throw new BadRequestException(
      'That period has not finished yet. Close it after its last day.',
    );
}
