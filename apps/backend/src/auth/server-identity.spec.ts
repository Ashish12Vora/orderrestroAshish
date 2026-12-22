import { createPublicKey, verify } from 'node:crypto';
import { serverIdentity } from './server-identity';

describe('serverIdentity', () => {
  const secret = 'x'.repeat(48);
  const check = (id: ReturnType<typeof serverIdentity>, nonce: string) => {
    const key = createPublicKey({
      key: Buffer.from(id.publicKey, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const data = Buffer.from(`orderrestro-identity:${nonce}`);
    return (
      verify('sha256', data, key, Buffer.from(id.signature, 'base64')) &&
      verify(
        'sha256',
        data,
        { key, dsaEncoding: 'ieee-p1363' },
        Buffer.from(id.signatureRaw, 'base64'),
      )
    );
  };

  it('signs the nonce with a key that stays the same', () => {
    const a = serverIdentity(secret, 'aaaaaaaaaaaaaaaa');
    const b = serverIdentity(secret, 'bbbbbbbbbbbbbbbb');
    expect(a.publicKey).toBe(b.publicKey);
    expect(check(a, 'aaaaaaaaaaaaaaaa')).toBe(true);
    expect(check(a, 'bbbbbbbbbbbbbbbb')).toBe(false);
  });

  it('differs between installations', () => {
    expect(serverIdentity(secret, 'n'.repeat(16)).publicKey).not.toBe(
      serverIdentity('y'.repeat(48), 'n'.repeat(16)).publicKey,
    );
  });
});
