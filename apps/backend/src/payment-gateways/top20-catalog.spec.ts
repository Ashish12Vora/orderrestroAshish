import { BUILTIN_CATALOG, COUNTRY_NAMES } from './catalog-data';
import { listAdapters } from './adapters/registry';

// Top 20 economies by nominal GDP (IMF WEO, 2025 ranking order not significant).
const TOP20 = [
  'US',
  'CN',
  'DE',
  'JP',
  'IN',
  'GB',
  'FR',
  'IT',
  'CA',
  'BR',
  'RU',
  'KR',
  'AU',
  'MX',
  'ES',
  'ID',
  'NL',
  'TR',
  'SA',
  'CH',
];

// Rows that exist for a country; `active: false` rows are in the catalog but off until an admin switches them on.
const listed = (c: string) =>
  BUILTIN_CATALOG.filter((r) => r.countries.includes(c));
const forCountry = (c: string) => listed(c).filter((r) => r.active !== false);

describe('top-20 country coverage', () => {
  it.each(TOP20)('%s has a name and at least two listed providers', (c) => {
    expect(COUNTRY_NAMES[c]).toBeTruthy();
    expect(listed(c).length).toBeGreaterThanOrEqual(2);
  });

  it('the two providers named by the owner work in Brazil, and Mercado Pago in Mexico', () => {
    const br = forCountry('BR')
      .filter((r) => r.adapter)
      .map((r) => r.key);
    expect(br).toEqual(expect.arrayContaining(['mercadopago', 'openpix']));
    expect(forCountry('MX').map((r) => r.key)).toContain('mercadopago');
  });

  it('Pix-only OpenPix and the Latin-American Mercado Pago are not offered elsewhere', () => {
    for (const c of ['US', 'IN', 'DE', 'JP', 'GB', 'ES']) {
      const keys = forCountry(c).map((r) => r.key);
      expect(keys).not.toContain('openpix');
      expect(keys).not.toContain('mercadopago');
    }
    expect(BUILTIN_CATALOG.find((r) => r.key === 'openpix')!.countries).toEqual(
      ['BR'],
    );
  });

  it('region-bound providers stay in their region', () => {
    const only = (key: string, countries: string[]) =>
      expect(
        BUILTIN_CATALOG.find((r) => r.key === key)!.countries.sort(),
      ).toEqual(countries.sort());
    only('razorpay', ['IN']);
    only('xendit', ['ID']);
    only('iyzico', ['TR']);
    only('moyasar', ['SA']);
    only('toss-payments', ['KR']);
    only('alipay', ['CN']);
  });

  it('Stripe is not listed where it cannot onboard merchants', () => {
    const stripe = BUILTIN_CATALOG.find((r) => r.key === 'stripe')!;
    for (const c of ['IN', 'CN', 'RU', 'KR', 'ID', 'TR', 'SA']) {
      expect(stripe.countries).not.toContain(c);
    }
  });

  it('sanctions-exposed providers are off by default', () => {
    for (const r of BUILTIN_CATALOG.filter((x) => x.countries.includes('RU'))) {
      expect(r.active).toBe(false);
    }
  });

  it('every adapter has exactly one catalog row, and rows only name real adapters', () => {
    const adapterKeys = listAdapters()
      .map((a) => a.key)
      .sort();
    const rowAdapters = BUILTIN_CATALOG.filter((r) => r.adapter)
      .map((r) => r.adapter)
      .sort();
    expect(rowAdapters).toEqual(adapterKeys);
  });

  it('a currency-bound adapter is only listed in countries that use that currency', () => {
    const currencyOf: Record<string, string> = {
      BR: 'BRL',
      MX: 'MXN',
      AR: 'ARS',
      CL: 'CLP',
      CO: 'COP',
      PE: 'PEN',
      UY: 'UYU',
    };
    for (const key of ['mercadopago', 'openpix']) {
      const row = BUILTIN_CATALOG.find((r) => r.key === key)!;
      const adapter = listAdapters().find((a) => a.key === key)!;
      for (const c of row.countries) {
        expect(adapter.currencies).toContain(currencyOf[c]);
      }
    }
  });
});
