import * as bcrypt from 'bcrypt';
import { LOGIN_DUMMY_HASH } from './auth.service';

// The login path compares against LOGIN_DUMMY_HASH when the ID matches no
// account, so an unknown ID costs the same as a wrong password. Comparing
// against a malformed hash returns in microseconds and would undo that.
describe('login timing equalisation', () => {
  it('is a valid bcrypt hash at the same cost as stored passwords', () => {
    expect(LOGIN_DUMMY_HASH).toMatch(/^\$2[ab]\$12\$[./A-Za-z0-9]{53}$/);
  });

  it('does the full compare work instead of returning immediately', async () => {
    expect(await bcrypt.compare('anything', LOGIN_DUMMY_HASH)).toBe(false);

    const realHash = await bcrypt.hash('secret', 12);
    const time = async (hash: string) => {
      const t0 = process.hrtime.bigint();
      await bcrypt.compare('wrong', hash);
      return Number(process.hrtime.bigint() - t0) / 1e6;
    };
    const dummyMs = await time(LOGIN_DUMMY_HASH);
    const realMs = await time(realHash);
    // Same cost factor: generous slack for a loaded machine, but a fast-fail
    // (microseconds) can never reach half of a real compare.
    expect(dummyMs).toBeGreaterThan(realMs / 2);
  }, 30_000);
});
