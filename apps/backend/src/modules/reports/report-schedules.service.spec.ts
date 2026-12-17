import { BadRequestException } from '@nestjs/common';
import {
  ReportSchedulesService,
  isDue,
  periodFor,
} from './report-schedules.service';

describe('periodFor', () => {
  it('daily is yesterday', () => {
    expect(periodFor('DAILY', '2026-10-11')).toEqual({
      from: '2026-10-10',
      to: '2026-10-10',
    });
  });
  it('weekly is the previous seven days', () => {
    expect(periodFor('WEEKLY', '2026-10-12')).toEqual({
      from: '2026-10-05',
      to: '2026-10-11',
    });
  });
  it('monthly is the previous calendar month, across a year boundary', () => {
    expect(periodFor('MONTHLY', '2026-10-01')).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
    });
    expect(periodFor('MONTHLY', '2027-01-01')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });
});

describe('isDue', () => {
  const s = (frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY') => ({
    frequency,
    lastSentAt: null,
  });
  it('waits until 06:00 local', () => {
    expect(isDue(s('DAILY'), '2026-10-11', 5, null)).toBe(false);
    expect(isDue(s('DAILY'), '2026-10-11', 6, null)).toBe(true);
  });
  it('never sends twice on the same local day', () => {
    expect(isDue(s('DAILY'), '2026-10-11', 9, '2026-10-11')).toBe(false);
  });
  it('weekly goes out on Mondays, monthly on the 1st', () => {
    expect(isDue(s('WEEKLY'), '2026-10-12', 7, null)).toBe(true); // Monday
    expect(isDue(s('WEEKLY'), '2026-10-13', 7, null)).toBe(false);
    expect(isDue(s('MONTHLY'), '2026-11-01', 7, null)).toBe(true);
    expect(isDue(s('MONTHLY'), '2026-11-02', 7, null)).toBe(false);
  });
});

describe('ReportSchedulesService.deliver permission reauthorization', () => {
  const schedule = (reportKey: string) => ({
    id: 's1',
    branchId: 'b1',
    reportKey,
    frequency: 'DAILY' as const,
    format: 'csv',
    recipients: ['owner@example.com'],
    isActive: true,
    lastSentAt: null,
    lastError: null,
    createdAt: new Date(),
  });

  function build(userPerms: string[][]) {
    const prisma = {
      branch: {
        findUnique: jest.fn().mockResolvedValue({ restaurantId: 'r1' }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue(
          userPerms.map((keys) => ({
            role: {
              permissions: keys.map((key) => ({ permission: { key } })),
            },
            permissionOverrides: [],
          })),
        ),
      },
      reportSchedule: { update: jest.fn().mockResolvedValue({}) },
    };
    const reports = {
      run: jest.fn().mockResolvedValue({
        key: 'table-turnover',
        title: 'Table turnover',
        columns: ['Table'],
        rows: [['Table 3']],
      }),
    };
    const email = {
      isConfigured: () => true,
      sendEach: jest.fn().mockResolvedValue({ sent: 1, failed: 0 }),
    };
    const time = {
      tzForBranch: jest.fn().mockResolvedValue('Asia/Kolkata'),
    };
    const svc = new ReportSchedulesService(
      prisma as never,
      reports as never,
      email as never,
      time as never,
    );
    return { svc, reports, email };
  }

  it('skips delivery when no active user holds the required permission', async () => {
    const { svc, reports } = build([['reports.access']]);
    await expect(
      svc.deliver(schedule('table-turnover'), '2026-12-11'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(reports.run).not.toHaveBeenCalled();
  });

  it('delivers while some active user still holds the permission', async () => {
    const { svc, email } = build([
      ['reports.access'],
      ['reports.access', 'dashboard.sales.view'],
    ]);
    await svc.deliver(schedule('table-turnover'), '2026-12-11');
    expect(email.sendEach).toHaveBeenCalled();
  });

  it('does not gate reports that need no extra permission', async () => {
    const { svc, reports } = build([]);
    await svc.deliver(schedule('reservations'), '2026-12-11');
    expect(reports.run).toHaveBeenCalled();
  });
});
