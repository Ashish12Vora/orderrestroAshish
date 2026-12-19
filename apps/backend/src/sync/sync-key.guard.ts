import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { SyncService } from './sync.service';

/**
 * Machine-to-machine auth for /v1/sync-peer/*: shared SYNC_API_KEY.
 * Also gates the peer channel against multi-tenant installs (BSI-BUGHUNT-2026-12-19,
 * Sync-Tenancy finding): sync_changes has no tenant dimension, so pull/push
 * would leak and overwrite across tenants. A single-restaurant install with
 * closed sign-up is the designed scope of the sync channel.
 */
@Injectable()
export class SyncKeyGuard implements CanActivate {
  constructor(
    private readonly sync: SyncService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    const given = String(req.headers['x-sync-key'] ?? '');
    const s = await this.sync.state();
    if (s.role !== 'server' || !s.apiKey || !given)
      throw new UnauthorizedException();
    const a = Buffer.from(given);
    const b = Buffer.from(s.apiKey);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      throw new UnauthorizedException();
    if (process.env.ALLOW_PUBLIC_SIGNUP === 'true') {
      throw new ForbiddenException(
        'Sync peers are not supported on multi-tenant installs (public sign-up is open).',
      );
    }
    const tenants = await this.prisma.restaurant.count();
    if (tenants > 1) {
      throw new ForbiddenException(
        'Sync peers are not supported on multi-tenant installs (multiple restaurants).',
      );
    }
    return true;
  }
}
