import {
  buildQrPayload,
  crc16,
  isValidIban,
  parseTlv,
  qrSchemesFor,
  validateQrAccount,
} from '@nodedr-restaurant/types';

const tlv = (id: string, v: string) =>
  `${id}${String(v.length).padStart(2, '0')}${v}`;

describe('crc16', () => {
  it('matches the CCITT-FALSE check value', () => {
    expect(crc16('123456789')).toBe('29B1');
  });
});

describe('scheme availability', () => {
  it('offers a scheme only for its country AND currency', () => {
    expect(qrSchemesFor('IN', 'INR').map((s) => s.scheme)).toEqual(['UPI']);
    expect(qrSchemesFor('BR', 'BRL').map((s) => s.scheme)).toEqual(['PIX']);
    expect(qrSchemesFor('DE', 'EUR').map((s) => s.scheme)).toEqual(['EPC']);
    expect(qrSchemesFor('ID', 'IDR').map((s) => s.scheme)).toEqual(['QRIS']);
    expect(qrSchemesFor('BR', 'INR')).toEqual([]);
    expect(qrSchemesFor('US', 'USD')).toEqual([]);
    expect(qrSchemesFor('IN', 'EUR')).toEqual([]);
  });
});

describe('UPI', () => {
  it('builds the NPCI link and refuses other currencies', () => {
    const cfg = {
      scheme: 'UPI' as const,
      account: 'shop@okbank',
      payeeName: 'My Shop',
    };
    expect(
      buildQrPayload(cfg, { currency: 'INR', amount: 120.5, note: 'Order 7' }),
    ).toBe(
      'upi://pay?pa=shop@okbank&pn=My%20Shop&am=120.50&cu=INR&tn=Order%207',
    );
    expect(buildQrPayload(cfg, { currency: 'EUR', amount: 5 })).toBeNull();
  });
});

describe('Pix BR Code', () => {
  const cfg = {
    scheme: 'PIX' as const,
    account: 'chave@example.com',
    payeeName: 'Padaria São João',
    payeeCity: 'São Paulo',
  };
  const out = buildQrPayload(cfg, {
    currency: 'BRL',
    amount: 12.34,
    ref: 'ORD-7',
  })!;

  it('is a well-formed EMV payload with a valid CRC', () => {
    expect(out.startsWith('000201010211')).toBe(true);
    expect(out.slice(-8, -4)).toBe('6304');
    expect(out.slice(-4)).toBe(crc16(out.slice(0, -4)));
    const f = Object.fromEntries(parseTlv(out)!);
    expect(f['53']).toBe('986');
    expect(f['54']).toBe('12.34');
    expect(f['58']).toBe('BR');
    expect(f['59']).toBe('PADARIA SAO JOAO'); // accents stripped, upper-case
    expect(f['60']).toBe('SAO PAULO');
    expect(Object.fromEntries(parseTlv(f['26'])!)).toEqual({
      '00': 'br.gov.bcb.pix',
      '01': 'chave@example.com',
    });
    expect(Object.fromEntries(parseTlv(f['62'])!)['05']).toBe('ORD7'); // non-alphanumerics dropped
  });
  it('only works for BRL and needs a key', () => {
    expect(buildQrPayload(cfg, { currency: 'EUR', amount: 1 })).toBeNull();
    expect(
      buildQrPayload({ ...cfg, account: ' ' }, { currency: 'BRL', amount: 1 }),
    ).toBeNull();
  });
});

describe('EPC (SEPA) QR', () => {
  const cfg = {
    scheme: 'EPC' as const,
    account: 'DE89 3704 0044 0532 0130 00',
    payeeName: 'Gasthaus Muster',
  };
  it('validates IBANs', () => {
    expect(isValidIban('DE89370400440532013000')).toBe(true);
    expect(isValidIban('DE89370400440532013001')).toBe(false);
    expect(isValidIban('nonsense')).toBe(false);
  });
  it('lays out the 11 EPC lines', () => {
    const lines = buildQrPayload(cfg, {
      currency: 'EUR',
      amount: 9.9,
      note: 'Order 7',
    })!.split('\n');
    expect(lines).toEqual([
      'BCD',
      '002',
      '1',
      'SCT',
      '',
      'Gasthaus Muster',
      'DE89370400440532013000',
      'EUR9.90',
      '',
      '',
      'Order 7',
    ]);
  });
  it('refuses a bad IBAN or non-euro bill', () => {
    expect(
      buildQrPayload(
        { ...cfg, account: 'DE00' },
        { currency: 'EUR', amount: 1 },
      ),
    ).toBeNull();
    expect(buildQrPayload(cfg, { currency: 'USD', amount: 1 })).toBeNull();
  });
});

describe('QRIS', () => {
  const merchant =
    tlv('00', 'ID.CO.QRIS.WWW') + tlv('01', '0215ID1234567890123');
  const base =
    tlv('00', '01') +
    tlv('01', '11') +
    tlv('26', merchant) +
    tlv('52', '5812') +
    tlv('53', '360') +
    tlv('58', 'ID') +
    tlv('59', 'WARUNG MAKAN') +
    tlv('60', 'JAKARTA') +
    '6304';
  const staticQris = base + crc16(base);

  it('accepts a real-looking static code and rejects a corrupted one', () => {
    expect(validateQrAccount('QRIS', staticQris)).toBeNull();
    expect(
      validateQrAccount(
        'QRIS',
        staticQris.slice(0, -1) + (staticQris.endsWith('0') ? '1' : '0'),
      ),
    ).not.toBeNull();
    expect(validateQrAccount('QRIS', 'hello')).not.toBeNull();
  });
  it('turns it into a dynamic code carrying the amount, with a fresh CRC', () => {
    const out = buildQrPayload(
      { scheme: 'QRIS', account: staticQris },
      { currency: 'IDR', amount: 25000 },
    )!;
    const f = parseTlv(out)!;
    expect(Object.fromEntries(f)['01']).toBe('12');
    expect(Object.fromEntries(f)['54']).toBe('25000');
    expect(f.map(([id]) => id)).toEqual([...f.map(([id]) => id)].sort()); // tags stay in order
    expect(out.slice(-4)).toBe(crc16(out.slice(0, -4)));
    expect(Object.fromEntries(f)['26']).toBe(merchant); // merchant account untouched
  });
  it('is IDR only', () => {
    expect(
      buildQrPayload(
        { scheme: 'QRIS', account: staticQris },
        { currency: 'USD', amount: 1 },
      ),
    ).toBeNull();
  });
});
