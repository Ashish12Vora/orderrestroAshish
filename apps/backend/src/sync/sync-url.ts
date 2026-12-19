import { BadRequestException } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress } from '../modules/webhooks/net-guard';

// Sync clients fetch a server-administered URL and send SYNC_API_KEY plus
// ledger data to it (SSRF + exfiltration vector). Private/internal hosts are
// always rejected; IP literals are refused outright (a real sync server is
// named, and a raw address could be anything on the LAN).
const BLOCKED_HOST =
  /^(localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i;
const isPrivateV6 = /^(f[cd][0-9a-f]{2}:|fe80:|fc00|fd00)/i; // ULA fc00::/7, link-local fe80::/10

export function assertSyncUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BadRequestException(
      'Enter the server address, e.g. https://orders.example.com',
    );
  }
  if (u.protocol !== 'https:') {
    // An on-prem sync server may sit on http:// inside the LAN, but the
    // operator has to allow that host explicitly; nothing here is secret in
    // transit, so https is the sane default.
    throw new BadRequestException('The server address must use https://');
  }
  const host = u.hostname.toLowerCase();
  // IP literals and internal names can never be a real sync server.
  if (
    BLOCKED_HOST.test(host) ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    isPrivateV6.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  )
    throw new BadRequestException(
      'Enter the public address of the sync server, not an internal one.',
    );
  return raw;
}

/**
 * Second, resolution-based half of the SSRF guard (H4b). The string checks
 * above miss encoded literals (`https://2130706433` -> 127.0.0.1,
 * `https://[::ffff:127.0.0.1]` which URL canonicalizes to `::ffff:7f00:1`)
 * and DNS names that point at internal addresses. Every answer must be a
 * public IP; run before each client->server call against the stored URL.
 */
export async function assertSyncUrlResolves(
  raw: string,
  resolve: (host: string) => Promise<{ address: string; family: number }[]> = (
    h,
  ) => lookup(h, { all: true }),
): Promise<void> {
  let host: string;
  try {
    host = new URL(raw).hostname.replace(/^\[|\]$/g, '');
  } catch {
    throw new BadRequestException(
      'Enter the server address, e.g. https://orders.example.com',
    );
  }
  // IP literals skip resolution (nothing to resolve), but they must still
  // pass the private-address rules themselves — the string layer above misses
  // IPv4-mapped IPv6 (`[::ffff:169.254.169.254]`, canonicalized by URL to
  // `::ffff:a9fe:a9fe`), which otherwise reaches fetch() untouched.
  // isPrivateAddress reads these forms from the hextets, so dotted and hex
  // spellings, NAT64 and 6to4 are all covered; non-IP strings refuse.
  if (isIP(host)) return assertAddressesPublic([host]);
  const addresses = await resolve(host).catch(() => {
    throw new BadRequestException('Could not resolve the server address');
  });
  assertAddressesPublic(addresses.map((a) => a.address));
}

function assertAddressesPublic(addresses: string[]): void {
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a)))
    throw new BadRequestException(
      'The server address must be public; internal addresses are not allowed.',
    );
}

/**
 * Guarded fetch for client->server sync calls (BSI-BUGHUNT-2026-12-17 F8).
 * fetch() follows 3xx redirects and resolves DNS again for each hop, so a
 * sync server could redirect to a private address (or a rebinding DNS name
 * could be re-answered internally) after the pre-flight checks passed.
 * Redirects are therefore handled manually: every hop must re-pass BOTH
 * guards before the next request goes out. Residual gap: the connect-level
 * DNS resolution itself is still the platform's — closed for redirects and
 * re-checked per call, which is the practical attack surface for a stored,
 * operator-typed URL.
 */
export async function syncFetch(
  url: string,
  init: RequestInit = {},
  maxRedirects = 3,
): Promise<Response> {
  let current = url;
  for (let hop = 0; ; hop++) {
    assertSyncUrl(current);
    await assertSyncUrlResolves(current);
    const res = await fetch(current, {
      ...init,
      redirect: 'manual',
    });
    if (res.status < 300 || res.status >= 400 || maxRedirects === 0) return res;
    const location = res.headers.get('location');
    if (!location) return res;
    if (hop >= maxRedirects)
      throw new BadRequestException(
        'The sync server redirected too many times.',
      );
    current = new URL(location, current).toString();
  }
}
