import { isPrivateAddress } from '../modules/webhooks/net-guard';
import { assertSyncUrl, assertSyncUrlResolves } from './sync-url';

const resolver =
  (map: Record<string, { address: string; family: number }[]>) =>
  // eslint-disable-next-line @typescript-eslint/require-await -- matches the dns lookup signature the guard accepts
  async (h: string) => {
    const r = map[h];
    if (!r) throw new Error('nx');
    return r;
  };

describe('assertSyncUrl (string rules)', () => {
  it('still accepts a public https URL', () => {
    expect(() => assertSyncUrl('https://orders.example.com')).not.toThrow();
  });

  it('rejects dotted-quad literals regardless of privacy', () => {
    expect(() => assertSyncUrl('https://8.8.8.8/api')).toThrow(/internal/);
  });

  it('rejects the encoded decimal loopback literal', () => {
    expect(() => assertSyncUrl('https://2130706433/')).toThrow();
  });

  it('rejects http:// (a sync server is public by definition)', () => {
    expect(() => assertSyncUrl('http://orders.example.com')).toThrow(/https/);
  });
});

describe('assertSyncUrlResolves (resolution rules, H4b)', () => {
  it('accepts a DNS name on a public address', async () => {
    await expect(
      assertSyncUrlResolves(
        'https://orders.example.com',
        resolver({
          'orders.example.com': [{ address: '93.184.216.34', family: 4 }],
        }),
      ),
    ).resolves.toBeUndefined();
  });

  it('rejects a DNS name resolving into a private range', async () => {
    await expect(
      assertSyncUrlResolves(
        'https://orders.example.com',
        resolver({
          'orders.example.com': [{ address: '192.168.1.10', family: 4 }],
        }),
      ),
    ).rejects.toThrow(/public|internal/i);
  });

  it('rejects link-local (cloud metadata) answers', async () => {
    await expect(
      assertSyncUrlResolves(
        'https://orders.example.com',
        resolver({
          'orders.example.com': [{ address: '169.254.169.254', family: 4 }],
        }),
      ),
    ).rejects.toThrow();
  });

  it('rejects an IPv6-mapped loopback answer', async () => {
    expect(isPrivateAddress('::ffff:7f00:1')).toBe(true);
    await expect(
      assertSyncUrlResolves(
        'https://orders.example.com',
        resolver({
          'orders.example.com': [{ address: '::ffff:7f00:1', family: 6 }],
        }),
      ),
    ).rejects.toThrow();
  });

  it('rejects an unresolvable host', async () => {
    await expect(
      assertSyncUrlResolves(
        'https://no-such-host.invalid',
        // eslint-disable-next-line @typescript-eslint/require-await -- the sync throw must reject, not crash the guard
        async () => {
          throw new Error('nx');
        },
      ),
    ).rejects.toThrow(/Could not resolve/);
  });

  it('skips resolution for IP literals (string rules own those)', async () => {
    // 8.8.8.8 is an IP literal: no DNS lookup happens (an unresolvable-by-design
    // empty resolver must never be consulted), so the guard returns cleanly.
    await expect(
      assertSyncUrlResolves('https://8.8.8.8/api', resolver({})),
    ).resolves.toBeUndefined();
  });
});
