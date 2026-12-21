import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * The sync client fetches an address an operator typed in. LAN and loopback
 * peers are legitimate (that is what sync is for), but a few ranges have no
 * business being reachable from here and are the usual SSRF targets: cloud
 * metadata (link-local), unspecified and multicast addresses.
 */

/** Expand an IPv6 literal into eight 16-bit groups, or null if malformed. */
function ipv6Groups(addr: string): number[] | null {
  let a = addr.toLowerCase().split('%')[0];
  // Embedded dotted IPv4 tail (::ffff:1.2.3.4) -> two hex groups.
  const tail = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (tail) {
    const [b0, b1, b2, b3] = tail.slice(1).map(Number);
    if ([b0, b1, b2, b3].some((n) => n > 255)) return null;
    a =
      a.slice(0, tail.index) +
      ((b0 << 8) | b1).toString(16) +
      ':' +
      ((b2 << 8) | b3).toString(16);
  }
  const halves = a.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 1) return null;
  const parts = [
    ...head,
    ...Array<string>(halves.length === 2 ? fill : 0).fill('0'),
    ...rest,
  ];
  const groups = parts.map((p) => parseInt(p, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff)
    ? groups
    : null;
}

function blockedV4(o: number[]): boolean {
  const [a, b] = o;
  return (
    a === 0 || // "this network", incl. 0.0.0.0
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 100 && b === 100 && o[2] === 100 && o[3] === 200) || // Alibaba metadata
    a >= 224 // multicast, reserved, broadcast
  );
}

/** True when an IP literal points somewhere sync must never connect. */
export function isForbiddenAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return blockedV4(ip.split('.').map(Number));
  if (family !== 6) return true; // not an IP at all: refuse rather than guess
  const g = ipv6Groups(ip);
  if (!g) return true;
  // IPv4-mapped (::ffff:a.b.c.d) and the deprecated IPv4-compatible form
  // (::a.b.c.d) carry a v4 address; judge that address, not the wrapper.
  const zeros5 = g.slice(0, 5).every((x) => x === 0);
  if (zeros5 && (g[5] === 0xffff || g[5] === 0)) {
    const v4 = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
    // :: and ::1 fall out here as 0.0.0.0 / 0.0.0.1
    return g[5] === 0 && g[6] === 0 && g[7] === 1 ? false : blockedV4(v4);
  }
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0xfd00 && g[1] === 0x0ec2) return true; // AWS IMDS over IPv6
  return false;
}

export class SyncUrlError extends Error {}

/**
 * Validate and normalise a sync server address. Resolves names too, so a
 * hostname cannot be used to smuggle in a forbidden address.
 */
export async function assertSyncUrl(raw: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SyncUrlError('That is not a valid server address');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new SyncUrlError(
      'Server address must start with http:// or https://',
    );
  if (url.username || url.password)
    throw new SyncUrlError(
      'Server address must not contain a user name or password',
    );
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (isForbiddenAddress(host))
      throw new SyncUrlError('That server address is not allowed');
  } else {
    let addrs: { address: string }[];
    try {
      addrs = await lookup(host, { all: true });
    } catch {
      throw new SyncUrlError('Could not find that server address');
    }
    if (!addrs.length || addrs.some((a) => isForbiddenAddress(a.address)))
      throw new SyncUrlError('That server address is not allowed');
  }
  return url.origin + url.pathname.replace(/\/+$/, '');
}
