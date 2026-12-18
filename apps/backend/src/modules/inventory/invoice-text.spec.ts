import {
  afmChecksumOk,
  gstinChecksumOk,
  parseAmount,
  parseDate,
  parseInvoiceText,
} from './invoice-text';

const SAMPLE = `Fresh Farms Traders Pvt Ltd
GSTIN: 27AAPFU0939F1ZV
TAX INVOICE
Invoice No: FF/2026/0457
Invoice Date: 03/11/2026
Due Date: 18-11-2026
Paneer 10 kg   4,200.00
CGST @2.5%  105.00
SGST @2.5%  105.00
Grand Total: ₹ 1,24,410.50`;

const GREEK = `ΜΕΤΡΟ ΧΟΝΔΡΙΚΗ Α.Ε.
Αρ. τιμολογίου: FF/2026/0457
Ημερομηνία: 03/11/2026
Καθαρή αξία: 3.629,03
ΦΠΑ 24%: 870,97
Σύνολο: 4.500,00 €`;

describe('parseDate', () => {
  it.each([
    ['03/11/2026', '2026-11-03'],
    ['3-11-26', '2026-11-03'],
    ['2026-11-03', '2026-11-03'],
    ['3 Nov 2026', '2026-11-03'],
    ['3rd November, 2026', '2026-11-03'],
    ['Nov 3, 2026', '2026-11-03'],
  ])('%s', (i, o) => expect(parseDate(i)).toBe(o));
  it('rejects impossible dates', () => {
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('hello')).toBeNull();
  });
});

describe('parseAmount', () => {
  it('handles lakh grouping, symbols and decimals', () => {
    expect(parseAmount('₹ 1,24,410.50')).toBe(124410.5);
    expect(parseAmount('Rs.250/-')).toBe(250);
  });
  it('handles European thousands-dot / decimal-comma', () => {
    expect(parseAmount('4.500,00')).toBe(4500);
    expect(parseAmount('3.629,03')).toBe(3629.03);
    expect(parseAmount('1.234.567,89')).toBe(1234567.89);
    expect(parseAmount('€ 870,97')).toBe(870.97);
    expect(parseAmount('4,50')).toBe(4.5);
  });
  it('rejects junk and non-positive', () => {
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('1.234')).toBeNull(); // 3 decimals or 1234? do not guess
  });
});

describe('gstinChecksumOk', () => {
  it('accepts a valid GSTIN and rejects a corrupted one', () => {
    expect(gstinChecksumOk('27AAPFU0939F1ZV')).toBe(true);
    expect(gstinChecksumOk('27AAPFU0939F1ZX')).toBe(false);
    expect(gstinChecksumOk('short')).toBe(false);
  });
});

describe('afmChecksumOk', () => {
  it('accepts a valid 9-digit ΑΦΜ and rejects a corrupted one', () => {
    expect(afmChecksumOk('094259216')).toBe(true);
    expect(afmChecksumOk('094259217')).toBe(false);
    expect(afmChecksumOk('123456789')).toBe(false);
    expect(afmChecksumOk('09425921')).toBe(false);
    expect(afmChecksumOk('000000000')).toBe(false);
  });
});

describe('parseInvoiceText - Indian invoices', () => {
  it('extracts all header fields from a typical Indian invoice', () => {
    const r = parseInvoiceText(SAMPLE);
    expect(r.invoiceNumber).toBe('FF/2026/0457');
    expect(r.invoiceDate).toBe('2026-11-03');
    expect(r.dueDate).toBe('2026-11-18');
    expect(r.gstin).toBe('27AAPFU0939F1ZV');
    expect(r.gstinValid).toBe(true);
    expect(r.taxIdType).toBe('GSTIN');
    expect(r.taxAmount).toBe(210);
    expect(r.totalAmount).toBe(124410.5);
    expect(r.currency).toBe('INR');
    expect(r.supplierName).toBe('Fresh Farms Traders Pvt Ltd');
    expect(r.requiresReview).toBe(false);
    expect(r.confidence).toBe(1);
  });
  it('handles CRLF line endings', () => {
    expect(parseInvoiceText(SAMPLE.replace(/\n/g, '\r\n')).invoiceNumber).toBe(
      'FF/2026/0457',
    );
  });
  it('flags missing fields for human review instead of guessing', () => {
    const r = parseInvoiceText('some random text with no invoice data');
    expect(r.invoiceNumber).toBeNull();
    expect(r.totalAmount).toBeNull();
    expect(r.currency).toBeNull();
    expect(r.requiresReview).toBe(true);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it('flags a bad GSTIN checksum', () => {
    const r = parseInvoiceText(
      SAMPLE.replace('27AAPFU0939F1ZV', '27AAPFU0939F1ZX'),
    );
    expect(r.gstinValid).toBe(false);
    expect(r.requiresReview).toBe(true);
  });
  it('does not take the due date as the invoice date', () => {
    const r = parseInvoiceText(
      'Invoice No: A1\nDue Date: 01/12/2026\nDate: 02/11/2026\nTotal: 100',
    );
    expect(r.invoiceDate).toBe('2026-11-02');
  });
});

describe('parseInvoiceText - Greek invoices', () => {
  it('extracts all header fields from a typical Greek invoice', () => {
    const r = parseInvoiceText(GREEK);
    expect(r.invoiceNumber).toBe('FF/2026/0457');
    expect(r.invoiceDate).toBe('2026-11-03');
    expect(r.netAmount).toBe(3629.03);
    expect(r.taxAmount).toBe(870.97);
    expect(r.totalAmount).toBe(4500);
    expect(r.currency).toBe('EUR');
    expect(r.supplierName).toBe('ΜΕΤΡΟ ΧΟΝΔΡΙΚΗ Α.Ε.');
    expect(r.warnings).toEqual([]);
    expect(r.requiresReview).toBe(false);
    expect(r.confidence).toBe(1);
  });
  it('reads the number and date labels without diacritics or in caps', () => {
    const r = parseInvoiceText(
      'ΑΡΙΘΜΟΣ ΤΙΜΟΛΟΓΙΟΥ: 2026/117\nΗΜΕΡΟΜΗΝΙΑ: 12/02/2026\nΣΥΝΟΛΟ: 120,00',
    );
    expect(r.invoiceNumber).toBe('2026/117');
    expect(r.invoiceDate).toBe('2026-02-12');
    expect(r.totalAmount).toBe(120);
  });
  it('accepts Συνολικό ποσό and Πληρωτέο as the total label', () => {
    expect(parseInvoiceText('Συνολικό ποσό: 1.100,00').totalAmount).toBe(1100);
    expect(parseInvoiceText('Πληρωτέο: 1.100,00').totalAmount).toBe(1100);
  });
  it('warns instead of inventing a missing total', () => {
    const r = parseInvoiceText(GREEK.replace('Σύνολο: 4.500,00 €', ''));
    expect(r.totalAmount).toBeNull();
    expect(r.currency).toBeNull();
    expect(r.netAmount).toBe(3629.03);
    expect(r.taxAmount).toBe(870.97);
    expect(r.warnings).toContain('Total amount not found.');
    expect(r.requiresReview).toBe(true);
  });
  it('warns instead of guessing an ambiguous European amount', () => {
    const r = parseInvoiceText('Σύνολο: 1.234');
    expect(r.totalAmount).toBeNull();
    expect(r.warnings).toContain('Total amount not found.');
  });
  it('detects a Greek ΑΦΜ and reports its check digit', () => {
    const ok = parseInvoiceText(`ΑΦΜ: 094259216\nΣύνολο: 100,00`);
    expect(ok.gstin).toBe('094259216');
    expect(ok.taxIdType).toBe('AFM');
    expect(ok.gstinValid).toBe(true);
    expect(ok.requiresReview).toBe(true); // still no number/date

    const bad = parseInvoiceText(`ΑΦΜ: 094259217\nΣύνολο: 100,00`);
    expect(bad.gstinValid).toBe(false);
    expect(bad.warnings.join(' ')).toMatch(/ΑΦΜ/);
  });
  it('does not treat a 9-digit ΑΦΜ as a GSTIN', () => {
    const r = parseInvoiceText('ΑΦΜ: 094259216\nΣύνολο: 100,00');
    expect(r.gstinValid).toBe(true);
    expect(r.taxIdType).toBe('AFM');
  });
});

describe('parseInvoiceText - regressions', () => {
  it('parses the Indian sample identically to before the Greek support', () => {
    const r = parseInvoiceText(SAMPLE);
    // Whole-object check: the Greek additions must not shift any field.
    expect({
      invoiceNumber: r.invoiceNumber,
      invoiceDate: r.invoiceDate,
      dueDate: r.dueDate,
      supplierName: r.supplierName,
      gstin: r.gstin,
      gstinValid: r.gstinValid,
      taxAmount: r.taxAmount,
      totalAmount: r.totalAmount,
      currency: r.currency,
      confidence: r.confidence,
      requiresReview: r.requiresReview,
      warnings: r.warnings,
    }).toEqual({
      invoiceNumber: 'FF/2026/0457',
      invoiceDate: '2026-11-03',
      dueDate: '2026-11-18',
      supplierName: 'Fresh Farms Traders Pvt Ltd',
      gstin: '27AAPFU0939F1ZV',
      gstinValid: true,
      taxAmount: 210,
      totalAmount: 124410.5,
      currency: 'INR',
      confidence: 1,
      requiresReview: false,
      warnings: [],
    });
  });
  it('keeps plain rupee totals in INR', () => {
    const r = parseInvoiceText('Total: Rs. 4,200');
    expect(r.totalAmount).toBe(4200);
    expect(r.currency).toBe('INR');
  });
  it('survives huge or hostile input quickly', () => {
    const t0 = Date.now();
    parseInvoiceText(
      'Invoice No: ' + '9'.repeat(100_000) + '\n' + 'total '.repeat(5_000),
    );
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});
