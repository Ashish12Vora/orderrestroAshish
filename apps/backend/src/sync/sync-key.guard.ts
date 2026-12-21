import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { SyncService } from './sync.service';

/** Machine-to-machine auth for /v1/sync-peer/*: shared SYNC_API_KEY. */
@Injectable()
export class SyncKeyGuard implements CanActivate {
  constructor(private readonly sync: SyncService) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    const given = String(req.headers['x-sync-key'] ?? '');
    const s = await this.sync.state();
    if (s.role !== 'server' || !s.apiKey || !given)
      throw new UnauthorizedException();
    if (await this.sync.isMultiTenant())
      throw new ForbiddenException({
        statusCode: 403,
        code: 'SYNC_SINGLE_TENANT_ONLY',
        message: 'Peer sync is only available on single-restaurant servers.',
      });
    const a = Buffer.from(given);
    const b = Buffer.from(s.apiKey);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      throw new UnauthorizedException();
    return true;
  }
}
