import {
  DEFAULT_VAT_CATEGORIES,
  buildDetails,
  invoiceXml,
  parseResponse,
  parseVatCategories,
  retryDelayMs,
} from './mydata.domain';

describe('buildDetails', () => {
  it('splits by rate and adds up to the cent', () => {
    const r = buildDetails(
      [
        { grossCents: 1240, ratePercent: 24 },
        { grossCents: 1130, ratePercent: 13 },
        { grossCents: 333, ratePercent: 13 },
      ],
      2703,
      DEFAULT_VAT_CATEGORIES,
    );
    expect(r.totalCents).toBe(2703);
    expect(r.details.reduce((a, d) => a + d.netCents + d.vatCents, 0)).toBe(
      2703,
    );
    expect(r.details.map((d) => d.vatCategory).sort()).toEqual([1, 2]);
  });

  it('gives negative amounts for a refund', () => {
    const r = buildDetails(
      [{ grossCents: 1240, ratePercent: 24 }],
      -620,
      DEFAULT_VAT_CATEGORIES,
    );
    expect(r.totalCents).toBe(-620);
    expect(r.details[0].netCents + r.details[0].vatCents).toBe(-620);
  });

  it('refuses a rate with no category instead of guessing', () => {
    expect(() =>
      buildDetails(
        [{ grossCents: 100, ratePercent: 5 }],
        100,
        DEFAULT_VAT_CATEGORIES,
      ),
    ).toThrow(/5% VAT rate/);
  });

  it('uses an admin-supplied map', () => {
    const r = buildDetails([{ grossCents: 500, ratePercent: 5 }], 500, {
      '5': 3,
    });
    expect(r.details[0].vatCategory).toBe(3);
  });

  it('refuses a sale with no taxable lines', () => {
    expect(() => buildDetails([], 0, DEFAULT_VAT_CATEGORIES)).toThrow();
  });
});

describe('parseVatCategories', () => {
  it('defaults when absent and validates input', () => {
    expect(parseVatCategories(null)).toEqual(DEFAULT_VAT_CATEGORIES);
    expect(parseVatCategories({ '24': 1, '0': 8 })).toEqual({
      '24': 1,
      '0': 8,
    });
    expect(() => parseVatCategories({ '24': 99 })).toThrow();
    expect(() => parseVatCategories({ abc: 1 })).toThrow();
    expect(() => parseVatCategories({})).toThrow();
    expect(() => parseVatCategories([1])).toThrow();
  });
});

describe('invoiceXml', () => {
  const base = {
    vatNumber: '123456789',
    country: 'GR',
    establishment: 0,
    series: 'A',
    number: 7,
    issueDate: '2026-12-21',
    invoiceType: '11.1' as const,
    currency: 'EUR',
    paymentType: 5 as const,
    details: [{ netCents: 1000, vatCents: 240, vatCategory: 1 }],
  };
  it('carries the totals, type and issuer', () => {
    const x = invoiceXml(base);
    expect(x).toContain('<vatNumber>123456789</vatNumber>');
    expect(x).toContain('<invoiceType>11.1</invoiceType>');
    expect(x).toContain('<aa>7</aa>');
    expect(x).toContain('<totalNetValue>10.00</totalNetValue>');
    expect(x).toContain('<totalVatAmount>2.40</totalVatAmount>');
    expect(x).toContain('<totalGrossValue>12.40</totalGrossValue>');
    expect(x).toContain('<currency>EUR</currency>');
    expect(x).not.toContain('correlatedInvoices');
  });
  it('writes a credit note with positive amounts and the original mark', () => {
    const x = invoiceXml({
      ...base,
      invoiceType: '11.4',
      details: [{ netCents: -500, vatCents: -120, vatCategory: 1 }],
      correlatedMark: '400001',
    });
    expect(x).toContain('<totalGrossValue>6.20</totalGrossValue>');
    expect(x).toContain('<correlatedInvoices>400001</correlatedInvoices>');
  });
  it('escapes text', () => {
    expect(invoiceXml({ ...base, series: 'A&<B' })).toContain('A&amp;&lt;B');
  });
});

describe('parseResponse', () => {
  const ok =
    '<ResponsesDoc><response><index>1</index><invoiceUid>UID1</invoiceUid><invoiceMark>400001</invoiceMark><qrUrl>https://x/?a=1&amp;b=2</qrUrl><statusCode>Success</statusCode></response></ResponsesDoc>';
  it('accepts success with a mark and reads the QR', () => {
    expect(parseResponse(200, ok)).toMatchObject({
      state: 'ACCEPTED',
      mark: '400001',
      uid: 'UID1',
      qrUrl: 'https://x/?a=1&b=2',
    });
  });
  it('treats success without a mark as retryable, never accepted', () => {
    expect(
      parseResponse(200, '<r><statusCode>Success</statusCode></r>').state,
    ).toBe('RETRY');
  });
  it('rejects validation errors for good', () => {
    const r = parseResponse(
      200,
      '<r><statusCode>ValidationError</statusCode><errors><error><message>Bad VAT</message><code>203</code></error></errors></r>',
    );
    expect(r).toMatchObject({
      state: 'REJECTED',
      errorCode: '203',
      errorText: 'Bad VAT',
    });
  });
  it('retries server trouble, throttling, auth problems and unknown answers', () => {
    expect(parseResponse(503, '').state).toBe('RETRY');
    expect(parseResponse(429, '').state).toBe('RETRY');
    expect(parseResponse(401, '').state).toBe('RETRY');
    expect(
      parseResponse(200, '<r><statusCode>TechnicalError</statusCode></r>')
        .state,
    ).toBe('RETRY');
    expect(parseResponse(200, 'not xml').state).toBe('RETRY');
  });
});

describe('retryDelayMs', () => {
  it('doubles and caps', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(3)).toBe(240_000);
    expect(retryDelayMs(50)).toBe(6 * 3_600_000);
  });
});
