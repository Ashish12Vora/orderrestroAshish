import type { NetworkInterfaceInfo } from 'node:os';

// Adapters a phone on the restaurant WiFi cannot reach.
const VIRTUAL =
  /vethernet|virtualbox|vmware|vmnet|wsl|docker|veth|^br-|virbr|hyper-v|loopback|tailscale|zerotier|^tun|^tap/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * Addresses phones can use to reach this server.
 * MOBILE_LAN_URL (comma separated) wins; otherwise, only where the server runs
 * directly on the restaurant PC (LAN_PAIRING=1, set by the Windows app), its own
 * network cards. In a container the interfaces are not the restaurant's, so
 * nothing is guessed.
 */
export function lanAddresses(
  env: NodeJS.ProcessEnv,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): string[] {
  const set = (env.MOBILE_LAN_URL ?? '')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter((u) => /^https?:\/\//i.test(u));
  if (set.length) return set;
  if (env.LAN_PAIRING !== '1') return [];
  const port = env.WEB_PORT || '1995';
  return (
    Object.entries(interfaces)
      .filter(([name]) => !VIRTUAL.test(name))
      .flatMap(([, list]) => list ?? [])
      .filter(
        (i) => !i.internal && i.family === 'IPv4' && PRIVATE.test(i.address),
      )
      // Home and shop routers hand out 192.168 addresses: most likely first.
      .sort(
        (a, b) =>
          Number(b.address.startsWith('192.168.')) -
          Number(a.address.startsWith('192.168.')),
      )
      .map((i) => `http://${i.address}:${port}`)
  );
}
