import type { NetworkInterfaceInfo } from 'node:os';
import { lanAddresses } from './lan-addresses';

const nic = (address: string, internal = false) =>
  [{ address, internal, family: 'IPv4' }] as NetworkInterfaceInfo[];
const cards = {
  'Loopback Pseudo-Interface 1': nic('127.0.0.1', true),
  'vEthernet (WSL)': nic('172.20.0.1'),
  Ethernet: nic('10.0.0.4'),
  'Wi-Fi': nic('192.168.1.20'),
};

describe('lanAddresses', () => {
  it('lists real restaurant-network cards, 192.168 first', () => {
    expect(lanAddresses({ LAN_PAIRING: '1' }, cards)).toEqual([
      'http://192.168.1.20:1995',
      'http://10.0.0.4:1995',
    ]);
  });
  it('guesses nothing inside a container', () => {
    expect(lanAddresses({}, cards)).toEqual([]);
  });
  it('lets the owner name the address', () => {
    expect(lanAddresses({ MOBILE_LAN_URL: 'http://pos.lan:8080/' }, cards)).toEqual([
      'http://pos.lan:8080',
    ]);
  });
});
