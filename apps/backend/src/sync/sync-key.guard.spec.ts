import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { SyncKeyGuard } from './sync-key.guard';
import { SyncService } from './sync.service';

/**
 * BSI-BUGHUNT-2026-12-19 (Sync-Tenancy): the peer channel assumes one tenant
 * per installation. The guard must refuse to serve peers when the install is
 * multi-tenant (public sign-up open or more than one restaurant), because
 * sync_changes carries no tenant dimension yet.
 */

type StateShape = {
  role: string;
  apiKey: string | null;
};

const mkGuard = (
  state: StateShape,
  counts: { restaurants: number },
): SyncKeyGuard => {
  const sync = {
    state: () => Promise.resolve({ enabled: true, seeded: true, ...state }),
  } as unknown as SyncService;
  const prisma = {
    restaurant: { count: () => Promise.resolve(counts.restaurants) },
  } as never;
  return new SyncKeyGuard(sync, prisma);
};

const call = async (g: SyncKeyGuard, key?: string) => {
  const req = {
    headers: key ? { 'x-sync-key': key } : {},
  } as unknown as Request;
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return g.canActivate(ctx);
};

describe('SyncKeyGuard tenancy lock (BSI-BUGHUNT-2026-12-19)', () => {
  it('accepts a matching key on a single-tenant install', async () => {
    const g = mkGuard({ role: 'server', apiKey: 'secret' }, { restaurants: 1 });
    await expect(call(g, 'secret')).resolves.toBe(true);
  });

  it('still rejects a wrong key before any tenancy check', async () => {
    const g = mkGuard({ role: 'server', apiKey: 'secret' }, { restaurants: 1 });
    await expect(call(g, 'other')).rejects.toThrow(UnauthorizedException);
  });

  it('rejects every peer when public sign-up is open', async () => {
    process.env.ALLOW_PUBLIC_SIGNUP = 'true';
    try {
      const g = mkGuard(
        { role: 'server', apiKey: 'secret' },
        { restaurants: 1 },
      );
      // 403, not 401: the key itself is valid; the channel refuses this topology.
      await expect(call(g, 'secret')).rejects.toThrow(ForbiddenException);
    } finally {
      delete process.env.ALLOW_PUBLIC_SIGNUP;
    }
  });

  it('rejects every peer when the install holds two restaurants', async () => {
    const g = mkGuard({ role: 'server', apiKey: 'secret' }, { restaurants: 2 });
    await expect(call(g, 'secret')).rejects.toThrow(ForbiddenException);
  });

  it('keeps rejecting when role is client', async () => {
    const g = mkGuard({ role: 'client', apiKey: 'secret' }, { restaurants: 1 });
    await expect(call(g, 'secret')).rejects.toThrow(UnauthorizedException);
  });
});
