import { ReservationsService } from './reservations.service';

describe('ReservationsService list cap', () => {
  it('caps reservation list at 500 rows', async () => {
    const prisma = {
      reservation: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new ReservationsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await service.list('b1');
    expect(prisma.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
