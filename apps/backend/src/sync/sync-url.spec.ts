import { assertSyncUrl, isForbiddenAddress } from './sync-url';

describe('sync url guard', () => {
  it.each([
    '169.254.169.254',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '100.100.100.200',
    '::',
    'fe80::1',
    'ff02::1',
    'fd00:ec2::254',
    '::ffff:169.254.169.254',
    '::ffff:a9fe:a9fe',
    '::169.254.169.254',
    '0:0:0:0:0:ffff:0.0.0.0',
  ])('refuses %s', (ip) => expect(isForbiddenAddress(ip)).toBe(true));

  it.each([
    '127.0.0.1',
    '192.168.1.40',
    '10.0.0.5',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:192.168.1.40',
    'fd12:3456::1',
    '8.8.8.8',
  ])('allows %s (LAN and loopback peers are legitimate)', (ip) =>
    expect(isForbiddenAddress(ip)).toBe(false),
  );

  it('rejects bad schemes, credentials and mapped metadata addresses', async () => {
    await expect(assertSyncUrl('ftp://192.168.1.40')).rejects.toThrow();
    await expect(assertSyncUrl('http://u:p@192.168.1.40')).rejects.toThrow();
    await expect(
      assertSyncUrl('http://[::ffff:169.254.169.254]/'),
    ).rejects.toThrow();
    await expect(
      assertSyncUrl('http://169.254.169.254/latest'),
    ).rejects.toThrow();
    await expect(assertSyncUrl('nonsense')).rejects.toThrow();
  });

  it('normalises a valid address', async () => {
    await expect(assertSyncUrl('http://192.168.1.40:3001/')).resolves.toBe(
      'http://192.168.1.40:3001',
    );
  });
});
