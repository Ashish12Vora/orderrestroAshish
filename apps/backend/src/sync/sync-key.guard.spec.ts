import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { SyncKeyGuard } from './sync-key.guard';
import type { SyncService } from './sync.service';

const ctx = (key: string) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ headers: { 'x-sync-key': key } }),
    }),
  }) as unknown as ExecutionContext;

const guard = (multi: boolean) =>
  new SyncKeyGuard({
    state: () => Promise.resolve({ role: 'server', apiKey: 'secret-key' }),
    isMultiTenant: () => Promise.resolve(multi),
  } as unknown as SyncService);

describe('SyncKeyGuard', () => {
  it('accepts the right key on a single-restaurant server', async () => {
    await expect(guard(false).canActivate(ctx('secret-key'))).resolves.toBe(
      true,
    );
  });

  it('rejects a wrong key', async () => {
    await expect(
      guard(false).canActivate(ctx('nope-nope-no')),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refuses peer sync once the server holds several tenants', async () => {
    await expect(
      guard(true).canActivate(ctx('secret-key')),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
