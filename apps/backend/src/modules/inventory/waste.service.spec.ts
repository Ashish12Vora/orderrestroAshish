import { WasteService } from './waste.service';

describe('WasteService.listWasteLogs', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      wasteLog: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new WasteService(prisma as never, {} as never);
    await svc.listWasteLogs('b1');
    expect(prisma.wasteLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
