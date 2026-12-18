import { pickWindowsPrinter } from './escpos-windows';

const queues = [
  { name: 'Fax', port: 'SHRFAX:' },
  { name: 'Microsoft Print to PDF', port: 'PORTPROMPT:' },
  { name: 'POS-X Thermal Printer #1', port: 'IP_192.168.0.192' },
  { name: 'POS-X Thermal Printer #2', port: 'IP_192.168.0.192' },
  { name: 'POS-X Thermal Printer', port: 'USB002' },
];

describe('pickWindowsPrinter', () => {
  it('returns null when no printers are installed', () => {
    expect(pickWindowsPrinter([], null)).toBeNull();
  });

  it('prefers the configured queue when it exists', () => {
    expect(pickWindowsPrinter(queues, 'POS-X Thermal Printer #1')).toBe(
      'POS-X Thermal Printer #1',
    );
  });

  it('ignores a configured name that is not installed', () => {
    expect(pickWindowsPrinter(queues, 'Old Printer')).toBe(
      'POS-X Thermal Printer',
    );
  });

  it('prefers a USB-attached POS queue over stale IP duplicates', () => {
    expect(pickWindowsPrinter(queues, null)).toBe('POS-X Thermal Printer');
  });

  it('falls back to any POS/thermal queue when none is on USB', () => {
    const ipOnly = queues.filter((q) => q.port.startsWith('IP_'));
    expect(pickWindowsPrinter(ipOnly, null)).toBe('POS-X Thermal Printer #1');
  });

  it('falls back to the first installed printer', () => {
    expect(
      pickWindowsPrinter([{ name: 'OfficeJet', port: 'WSD-1' }], null),
    ).toBe('OfficeJet');
  });
});
