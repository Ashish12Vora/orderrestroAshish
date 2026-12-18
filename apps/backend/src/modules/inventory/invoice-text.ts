// Pulls the header fields out of pasted/copied supplier-invoice text so the
// "record invoice" form can be pre-filled. Pure and dependency-free: it runs
// the same on Linux, macOS, Windows, Android and iOS because it only sees a
// string. Nothing here is trusted - the caller shows the result for a human
// to confirm, and `warnings` says exactly what needs a second look.
//
// Two regimes are understood: Indian (GSTIN, INR, "1,23,456.78" lakh grouping)
// and Greek (ΑΦΜ, EUR, "4.500,00" thousands-dot/decimal-comma). Labels are
// matched after diacritics are folded away, so "Καθαρή αξία" and "ΚΑΘΑΡΗ ΑΞΙΑ"
// both work. Ambiguous input stays null and turns into a warning - the parser
// never invents a value to fill a gap.

export interface ParsedInvoice {
  invoiceNumber: string | null;
  invoiceDate: string | null; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  supplierName: string | null;
  /** Indian GSTIN or Greek ΑΦΜ, whichever the invoice carries. */
  gstin: string | null;
  gstinValid: boolean | null;
  /** Which check the `gstinValid` flag used: GSTIN checksum or ΑΦΜ check digit. */
  taxIdType: 'GSTIN' | 'AFM' | null;
  netAmount: number | null;
  taxAmount: number | null;
  totalAmount: number | null;
  currency: 'INR' | 'EUR' | null;
  confidence: number; // 0..1, share of the four key fields found
  requiresReview: boolean;
  warnings: string[];
}

export const MAX_INVOICE_TEXT = 20_000;

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Strips combining accents and folds final sigma, so Greek labels match with
 * or without tonos ("Ημερομηνία" / "ΗΜΕΡΟΜΗΝΙΑ" / "ημερομηνια"). Case is left
 * alone; every label regex below carries the `i`+`u` flags (plain `i` does not
 * case-fold non-ASCII).
 */
function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u03c2/g, '\u03c3');
}

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  )
    return null;
  return dt.toISOString().slice(0, 10);
}

/** Parses 03/11/2026, 3-11-26, 2026-11-03, 3 Nov 2026, Nov 3, 2026. India = day first. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = s.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{2,4})\b/,
  );
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) {
    return iso(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
  }
  m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) {
    return iso(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  }
  return null;
}

const GSTIN_RE = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/;
const GST_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Verifies the GSTIN check character (mod-36 Luhn variant used by GSTN). */
export function gstinChecksumOk(gstin: string): boolean {
  if (gstin.length !== 15) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GST_CHARS.indexOf(gstin[i]);
    if (v < 0) return false;
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
}

/**
 * Greek ΑΦΜ: 9 digits, the 9th is a check digit - sum(digit * 2^n) over the
 * first eight, mod 11, mod 10. Older numbers start with 0, so that is allowed.
 */
export function afmChecksumOk(afm: string): boolean {
  if (!/^\d{9}$/.test(afm) || afm === '000000000') return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(afm[i]) * 2 ** (8 - i);
  return (sum % 11) % 10 === Number(afm[8]);
}

/**
 * "1,23,456.78", "₹ 4,500", "Rs.250/-", "4.500,00" and "3.629,03" -> number.
 * Null if not a sane amount. When separators are ambiguous ("1.234") the
 * answer is null rather than a guess.
 */
export function parseAmount(raw: string): number | null {
  const s = raw
    .replace(/rs\.?|inr|eur/gi, '')
    .replace(/[^\d.,]/g, '')
    .replace(/^[.,]+/, '')
    .replace(/[.,]+$/, '');
  if (!s) return null;

  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  let normalized: string;

  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // European: "." groups thousands, "," is the decimal mark (4.500,00).
      if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s)) return null;
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Indian/Western: "," groups thousands, "." is the decimal mark.
      if (!/^\d{1,3}(?:,\d{2,3})*\.\d{1,2}$/.test(s)) return null;
      normalized = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    if (/^\d{1,3}(?:,\d{3})+$/.test(s)) {
      // 4,500 / 1,234,567 - grouped thousands.
      normalized = s.replace(/,/g, '');
    } else if (/^\d{1,3}(?:,\d{2,3}){2,}$/.test(s)) {
      // 1,24,410 - Indian lakh grouping.
      normalized = s.replace(/,/g, '');
    } else if (/^\d{1,3},\d{1,2}$/.test(s)) {
      // 4,50 - a single comma with 1-2 trailing digits is a Greek decimal.
      normalized = s.replace(',', '.');
    } else {
      return null;
    }
  } else if (hasDot) {
    if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) {
      // 1.234.567 - grouped thousands, no decimals.
      normalized = s.replace(/\./g, '');
    } else if (/^\d+\.\d{1,2}$/.test(s)) {
      normalized = s;
    } else {
      return null; // e.g. "1.234": 3 decimals or 1234? Do not guess.
    }
  } else {
    normalized = s;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 && n < 1_000_000_000 ? n : null;
}

const AMOUNT = String.raw`(?:₹|rs\.?|inr|€|eur)?\s*(\d[\d.,]*\d|\d)`;

function lastAmount(text: string, labels: string[]): number | null {
  let found: number | null = null;
  for (const label of labels) {
    const re = new RegExp(
      String.raw`${label}[^\S\n]*[:=-]?[^\S\n]*${AMOUNT}`,
      'giu',
    );
    for (const m of text.matchAll(re)) {
      const n = parseAmount(m[1]);
      if (n !== null) found = n;
    }
    if (found !== null) return found; // earlier label = more specific
  }
  return null;
}

// "Αρ. τιμολογίου", "Αριθμός τιμολογίου", "Τιμολόγιο: ..." (never a bare header
// word like "ΤΙΜΟΛΟΓΙΟ ΠΩΛΗΣΗΣ" - that would capture the next word as a number).
const NUMBER_RE = new RegExp(
  String.raw`(?:` +
    String.raw`(?:tax\s+)?(?:invoice|bill|inv)\s*(?:no\.?|number|num|#)` +
    String.raw`|αρ\.?\s*τιμολογιου` +
    String.raw`|αριθμος?\s*τιμολογιου` +
    String.raw`|τιμολογιο\s*(?:νο\.?|no\.?|αρ\.?|#)` +
    String.raw`|τιμολογιο(?=\s*[:#])` +
    String.raw`)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/_.-]{1,29})`,
  'iu',
);

const SKIP_AS_INVOICE_DATE = /(?:due|expir|valid|ληξη|εξοφλη|προθεσμ)/iu;
const DATE_LABEL_RE = /(?:date|ημερομηνια|ημ\/νια)\s*[:.-]?\s*(.{6,30})/iu;
const DUE_DATE_RE =
  /(?:due\s*date|payment\s*due|pay\s*by|due\s*on|ληξη|εξοφληση|προθεσμια)\s*[:.-]?\s*([^\n]{6,30})/iu;

const AFM_RE = /(?:α\.?\s*φ\.?\s*μ\.?|αφμ)\s*[:.#-]?\s*(\d{9})(?!\d)/iu;

const GREEK_VAT = String.raw`φ\.?\s*π\.?\s*α\.?(?:\s*@?\s*[\d.,]+\s*%)?`;

const SUPPLIER_SKIP =
  /(?:invoice|bill|date|gst|total|page|original|duplicate|tax\b|τιμολογι|ημερομην|συνολ|φπα|αφμ|καθαρ|σελιδ|ληξ|προθεσμ)/iu;
// A "label: value" line whose value starts with a figure is a field, not a name.
const LABEL_VALUE_LINE = /^[^:\n]{1,30}:\s*[\d€₹]/u;
const GREEK_HINT = /(?:τιμολογι|συνολ|φπα|καθαρ|αφμ|ημερομην)/iu;
const LETTERS = /[A-Za-z\u0370-\u03ff\u1f00-\u1fff]{3}/u;

function detectCurrency(text: string, folded: string): 'INR' | 'EUR' | null {
  if (text.includes('€') || /\beur\b/iu.test(folded)) return 'EUR';
  if (text.includes('₹') || /\b(?:rs|inr)\b/iu.test(folded)) return 'INR';
  return null;
}

export function parseInvoiceText(input: string): ParsedInvoice {
  const text = input.replace(/\r/g, '').slice(0, MAX_INVOICE_TEXT);
  const folded = fold(text);
  const warnings: string[] = [];

  const numMatch = folded.match(NUMBER_RE);
  const invoiceNumber = numMatch ? numMatch[1].replace(/[.\-/]+$/, '') : null;

  let invoiceDate: string | null = null;
  for (const line of folded.split('\n')) {
    if (SKIP_AS_INVOICE_DATE.test(line)) continue;
    const m = line.match(DATE_LABEL_RE);
    if (m && (invoiceDate = parseDate(m[1]))) break;
  }
  if (!invoiceDate) {
    // Fall back to the first date anywhere that isn't labelled due/expiry.
    for (const line of folded.split('\n')) {
      if (SKIP_AS_INVOICE_DATE.test(line)) continue;
      const d = parseDate(line);
      if (d) {
        invoiceDate = d;
        break;
      }
    }
  }
  const dueMatch = folded.match(DUE_DATE_RE);
  const dueDate = dueMatch ? parseDate(dueMatch[1]) : null;

  let gstin: string | null = null;
  let gstinValid: boolean | null = null;
  let taxIdType: ParsedInvoice['taxIdType'] = null;
  const gm = folded.toUpperCase().match(GSTIN_RE);
  if (gm) {
    gstin = gm[1];
    gstinValid = gstinChecksumOk(gstin);
    taxIdType = 'GSTIN';
  } else {
    const am = folded.match(AFM_RE);
    if (am) {
      gstin = am[1];
      gstinValid = afmChecksumOk(gstin);
      taxIdType = 'AFM';
    }
  }
  if (gstin && !gstinValid) {
    warnings.push(
      taxIdType === 'AFM'
        ? 'Tax ID (ΑΦΜ) found but its check digit is wrong - verify it.'
        : 'GSTIN found but its check character is wrong - verify it.',
    );
  }

  const totalAmount = lastAmount(folded, [
    'grand\\s*total',
    'net\\s*payable',
    'amount\\s*payable',
    'συνολικο\\s*ποσο',
    'total\\s*amount\\s*due',
    'amount\\s*due',
    'invoice\\s*total',
    'total\\s*invoice\\s*value',
    'total\\s*amount',
    'πληρωτεο(?:\\s*ποσο)?',
    'συνολο',
    'total',
  ]);
  const netAmount = lastAmount(folded, [
    'καθαρη\\s*αξια',
    'net\\s*amount',
    'taxable\\s*value',
  ]);
  const cgst = lastAmount(folded, ['cgst(?:\\s*@?\\s*[\\d.,]+%)?']);
  const sgst = lastAmount(folded, [
    'sgst(?:\\s*@?\\s*[\\d.,]+%)?',
    'utgst(?:\\s*@?\\s*[\\d.,]+%)?',
  ]);
  const igst = lastAmount(folded, ['igst(?:\\s*@?\\s*[\\d.,]+%)?']);
  const vat = lastAmount(folded, [GREEK_VAT]);
  const taxParts = [cgst, sgst, igst, vat].filter(
    (v): v is number => v !== null,
  );
  const taxAmount = taxParts.length
    ? Math.round(taxParts.reduce((a, b) => a + b, 0) * 100) / 100
    : null;

  // Supplier = first meaningful line that is not a label/number-only line.
  const supplierName =
    text
      .split('\n')
      .map((l) => l.trim())
      .find(
        (l) =>
          l.length >= 3 &&
          l.length <= 80 &&
          LETTERS.test(l) &&
          !SUPPLIER_SKIP.test(fold(l)) &&
          !LABEL_VALUE_LINE.test(l) &&
          !/^\d/.test(l),
      ) ?? null;

  // Currency comes from the document itself; only when it carries no symbol do
  // we fall back to the regime the labels suggest.
  let currency: ParsedInvoice['currency'] = null;
  if (totalAmount !== null) {
    const explicit = detectCurrency(text, folded);
    if (explicit) currency = explicit;
    else if (taxIdType === 'AFM' || GREEK_HINT.test(folded)) currency = 'EUR';
    else currency = 'INR';
  }

  if (taxAmount !== null && totalAmount !== null && taxAmount > totalAmount) {
    warnings.push('Tax is larger than the total - check the amounts.');
  }
  if (!invoiceNumber) warnings.push('Invoice number not found.');
  if (!invoiceDate) warnings.push('Invoice date not found.');
  if (totalAmount === null) warnings.push('Total amount not found.');
  if (invoiceDate && dueDate && dueDate < invoiceDate)
    warnings.push('Due date is before the invoice date.');

  const key = [invoiceNumber, invoiceDate, totalAmount, supplierName];
  return {
    invoiceNumber,
    invoiceDate,
    dueDate,
    supplierName,
    gstin,
    gstinValid,
    taxIdType,
    netAmount,
    taxAmount,
    totalAmount,
    currency,
    confidence: key.filter((v) => v !== null).length / key.length,
    requiresReview:
      !invoiceNumber ||
      !invoiceDate ||
      totalAmount === null ||
      gstinValid === false ||
      warnings.length > 0,
    warnings,
  };
}
