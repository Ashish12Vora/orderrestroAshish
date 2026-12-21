/* eslint-disable @typescript-eslint/no-unsafe-member-access -- reading jest mock call arguments */
import { ConflictException } from '@nestjs/common';
import { assertDateOpen } from './period-lock';

const db = (lock: unknown) => ({
  periodClosing: { findFirst: jest.fn().mockResolvedValue(lock) },
});

describe('assertDateOpen', () => {
  it('lets a date through when no closed period covers it', async () => {
    const d = db(null);
    await expect(
      assertDateOpen(d as never, 'b1', '2026-03-15'),
    ).resolves.toBeUndefined();
    expect(d.periodClosing.findFirst.mock.calls[0][0].where).toMatchObject({
      branchId: 'b1',
      status: 'LOCKED',
      periodStart: { lte: new Date('2026-03-15T00:00:00.000Z') },
      periodEnd: { gte: new Date('2026-03-15T00:00:00.000Z') },
    });
  });

  it('refuses a date inside a closed month and names the range', async () => {
    const d = db({
      kind: 'MONTH',
      periodStart: new Date('2026-03-01T00:00:00.000Z'),
      periodEnd: new Date('2026-03-31T00:00:00.000Z'),
    });
    const err = await assertDateOpen(d as never, 'b1', '2026-03-15').catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as Error).message).toContain('closed month');
    expect((err as Error).message).toContain('2026-03-01 to 2026-03-31');
  });

  it('says year when the lock is a closed year', async () => {
    const d = db({
      kind: 'YEAR',
      periodStart: new Date('2025-01-01T00:00:00.000Z'),
      periodEnd: new Date('2025-12-31T00:00:00.000Z'),
    });
    await expect(
      assertDateOpen(d as never, 'b1', new Date('2025-06-01T00:00:00.000Z')),
    ).rejects.toThrow(/closed year/);
  });
});
