/* eslint-disable @typescript-eslint/no-unsafe-assignment -- hand-built prisma fake, jest mocks are untyped by design */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PublicReservationsService } from './public-reservations.service';

const TOKEN = 'guest-token-1234567890';

function build(status = 'CONFIRMED') {
  const reservation = {
    id: 'res-1',
    branchId: 'branch-1',
    customerName: 'Ada Lovelace',
    guestCount: 4,
    reservedAt: new Date(Date.now() + 3 * 60 * 60 * 1000),
    status,
    branch: { name: 'Demo Bistro' },
  };
  const prisma = {
    reservation: {
      findFirst: jest.fn().mockResolvedValue(reservation),
    },
  };
  const reservations = {
    updateStatus: jest.fn().mockResolvedValue(undefined),
  };
  const service = new PublicReservationsService(
    prisma as never,
    reservations as never,
  );
  return { service, prisma, reservations, reservation };
}

describe('PublicReservationsService', () => {
  it('shows the booking details for a valid token', async () => {
    const { service } = build();

    const view = await service.view(TOKEN);

    expect(view).toEqual({
      branchName: 'Demo Bistro',
      customerName: 'Ada Lovelace',
      guestCount: 4,
      reservedAt: expect.any(Date),
      status: 'CONFIRMED',
      canCancel: true,
    });
  });

  it('cancels through the normal staff transition', async () => {
    const { service, reservations } = build();

    await expect(service.cancel(TOKEN)).resolves.toEqual({ ok: true });
    expect(reservations.updateStatus).toHaveBeenCalledWith(
      'branch-1',
      'res-1',
      'CANCELLED',
    );
  });

  it('refuses to cancel a reservation that is already closed', async () => {
    const { service, reservations } = build('CANCELLED');

    const view = await service.view(TOKEN);
    expect(view.canCancel).toBe(false);
    await expect(service.cancel(TOKEN)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(reservations.updateStatus).not.toHaveBeenCalled();
  });

  it('treats a short token as not found without touching the database', async () => {
    const { service, prisma } = build();

    await expect(service.view('short')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.reservation.findFirst).not.toHaveBeenCalled();
  });

  it('treats an unknown token as not found', async () => {
    const { service, prisma } = build();
    prisma.reservation.findFirst.mockResolvedValue(null);

    await expect(service.cancel(TOKEN)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
