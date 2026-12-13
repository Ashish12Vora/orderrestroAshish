import { ReportSchedulesService } from './report-schedules.service';

describe('ReportSchedulesService list cap', () => {
  it('caps schedules at 500 rows', async () => {
    const prisma = {
      reportSchedule: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new ReportSchedulesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await service.list('b1');
    expect(prisma.reportSchedule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
