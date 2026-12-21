import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import type { PrismaService } from '../prisma/prisma.service';

// login() must spend a real bcrypt compare when the ID matches no account, so
// response timing cannot be used to tell existing IDs from unknown ones.
describe('login timing equalisation', () => {
  const makeService = () =>
    new AuthService(
      { user: { findMany: async () => [] } } as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
    );

  it('spends a real password compare on an unknown email', async () => {
    // What one cost-12 compare costs on this machine right now.
    const hash = await bcrypt.hash('x', 12);
    const t0 = process.hrtime.bigint();
    await bcrypt.compare('y', hash);
    const realMs = Number(process.hrtime.bigint() - t0) / 1e6;

    const t1 = process.hrtime.bigint();
    await expect(
      makeService().login({
        email: 'nobody@example.com',
        password: 'wrong-password',
      } as Parameters<AuthService['login']>[0]),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    const unknownMs = Number(process.hrtime.bigint() - t1) / 1e6;

    // Half of a real compare leaves room for a loaded machine, but a
    // fast-fail (no compare, or a malformed hash) can never get there.
    expect(unknownMs).toBeGreaterThan(realMs / 2);
  }, 30_000);
});
