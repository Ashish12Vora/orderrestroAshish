import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ReservationsService } from '../reservations/reservations.service';

/**
 * Guest self-service for one reservation, reached only through its
 * unguessable publicToken (the link in the confirmation/reminder email).
 * Like the delivery-tracking link, the token IS the credential: this
 * surface can read only that one booking's minimal details and cancel it
 * — never list or mutate anything else. No account needed.
 */
@Injectable()
export class PublicReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: ReservationsService,
  ) {}

  private async byToken(token: string) {
    if (typeof token !== 'string' || token.length < 20) {
      throw new NotFoundException('Reservation not found');
    }
    const reservation = await this.prisma.reservation.findFirst({
      where: { publicToken: token },
      include: { branch: { select: { name: true } } },
    });
    if (!reservation) throw new NotFoundException('Reservation not found');
    return reservation;
  }

  async view(token: string) {
    const r = await this.byToken(token);
    return {
      branchName: r.branch.name,
      customerName: r.customerName,
      guestCount: r.guestCount,
      reservedAt: r.reservedAt,
      status: r.status,
      canCancel: r.status === 'RESERVED' || r.status === 'CONFIRMED',
    };
  }

  async cancel(token: string) {
    const r = await this.byToken(token);
    if (r.status !== 'RESERVED' && r.status !== 'CONFIRMED') {
      throw new BadRequestException(
        'This reservation can no longer be cancelled online. Please contact the restaurant.',
      );
    }
    // The normal staff transition: table sync, realtime events, and the
    // reminder sweep's status filter all behave exactly as a staff cancel.
    await this.reservations.updateStatus(r.branchId, r.id, 'CANCELLED');
    return { ok: true };
  }
}
