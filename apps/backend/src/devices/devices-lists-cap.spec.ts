import { DevicesService } from './devices.service';

describe('DevicesService list cap', () => {
  it('caps POS devices at 500 rows', async () => {
    const prisma = {
      posDevice: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new DevicesService(prisma as never, {} as never);
    await service.list('r1');
    expect(prisma.posDevice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
