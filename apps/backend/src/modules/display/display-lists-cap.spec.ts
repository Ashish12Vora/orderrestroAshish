import { DisplayService } from './display.service';

describe('DisplayService list caps', () => {
  it('caps terminal list at 500 rows', async () => {
    const prisma = {
      displayTerminal: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new DisplayService(prisma as never);
    await service.terminals('b1');
    expect(prisma.displayTerminal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps ad list at 500 rows', async () => {
    const prisma = {
      displayAd: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new DisplayService(prisma as never);
    await service.ads('b1');
    expect(prisma.displayAd.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
