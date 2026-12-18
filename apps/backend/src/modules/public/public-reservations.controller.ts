import { Controller, Get, Header, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PublicReservationsService } from './public-reservations.service';

// Unauthenticated by design: the guest's manage/cancel link from their
// confirmation email. The unguessable per-reservation token is the only
// credential (same pattern as the delivery tracking link).
@ApiTags('public')
@Controller('v1/public/reservations')
export class PublicReservationsController {
  constructor(private readonly reservations: PublicReservationsService) {}

  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get(':token')
  view(@Param('token') token: string) {
    return this.reservations.view(token);
  }

  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/cancel')
  cancel(@Param('token') token: string) {
    return this.reservations.cancel(token);
  }
}
