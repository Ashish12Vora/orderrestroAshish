// Greece myDATA (AADE) document building and response reading. Pure functions: no database, no network.
// Written from AADE's public myDATA REST API description. NOT validated against AADE's schema or sandbox.

export type MydataEnvironment = 'TEST' | 'PRODUCTION';

export const MYDATA_BASE: Record<MydataEnvironment, string> = {
  TEST: 'https://mydataapidev.aade.gr',
  PRODUCTION: 'https://mydatapi.aade.gr/myDATA',
};

/** Retail sales receipt and its credit note (the simplified documents a till issues). */
export const TYPE_SALE = '11.1';
export const TYPE_CREDIT = '11.4';

/** AADE VAT categories by rate percent. An admin may override this per branch. */
export const DEFAULT_VAT_CATEGORIES: Record<string, number> = {
  '24': 1,
  '13': 2,
  '6': 3,
  '17': 4,
  '9': 5,
  '4': 6,
};

export interface GrossLine {
  grossCents: number;
  ratePercent: number;
}
export interface Detail {
  netCents: number;
  vatCents: number;
  vatCategory: number;
}

/** Checks an admin-supplied rate -> category map and fills in the defaults when absent. */
export function parseVatCategories(raw: unknown): Record<string, number> {
  if (raw == null) return { ...DEFAULT_VAT_CATEGORIES };
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new Error(
      'The VAT category map must be an object of rate: category.',
    );
  const out: Record<string, number> = {};
  for (const [rate, cat] of Object.entries(raw as Record<string, unknown>)) {
    const r = Number(rate);
    if (!Number.isFinite(r) || r < 0 || r > 100)
      throw new Error(`"${rate}" is not a VAT rate between 0 and 100.`);
    if (!Number.isInteger(cat) || (cat as number) < 1 || (cat as number) > 10)
      throw new Error(
        `The VAT category for ${rate}% must be a whole number from 1 to 10.`,
      );
    out[String(r)] = cat as number;
  }
  if (Object.keys(out).length === 0)
    throw new Error('Add at least one VAT rate.');
  return out;
}

/**
 * Splits a tax-inclusive sale into one detail per VAT rate. `targetCents` is the
 * amount the document must total (negative for a refund); it is shared over the
 * rate groups by their gross using the largest-remainder method so the parts add
 * up to the cent. A rate with no category in the map is refused, never guessed.
 */
export function buildDetails(
  lines: GrossLine[],
  targetCents: number,
  categories: Record<string, number>,
): { details: Detail[]; vatTotalCents: number; totalCents: number } {
  const sign = targetCents < 0 ? -1 : 1;
  const target = Math.abs(targetCents);
  const groups = new Map<number, number>();
  for (const l of lines) {
    if (categories[String(l.ratePercent)] === undefined)
      throw new Error(
        `A ${l.ratePercent}% VAT rate has no myDATA category. Add it under the myDATA settings or fix the item's tax rate.`,
      );
    groups.set(l.ratePercent, (groups.get(l.ratePercent) ?? 0) + l.grossCents);
  }
  const sumGross = [...groups.values()].reduce((a, b) => a + b, 0);
  if (sumGross <= 0) throw new Error('The sale has no taxable lines.');
  const shares = [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([rate, gross]) => {
      const exact = (target * gross) / sumGross;
      return {
        rate,
        floor: Math.floor(exact),
        frac: exact - Math.floor(exact),
      };
    });
  let left = target - shares.reduce((a, s) => a + s.floor, 0);
  [...shares]
    .sort((a, b) => b.frac - a.frac)
    .forEach((s) => {
      if (left > 0) {
        s.floor += 1;
        left -= 1;
      }
    });
  const details = shares.map((s) => {
    const net = Math.round(s.floor / (1 + s.rate / 100));
    return {
      netCents: sign * net,
      vatCents: sign * (s.floor - net),
      vatCategory: categories[String(s.rate)],
    };
  });
  return {
    details,
    vatTotalCents: details.reduce((a, d) => a + d.vatCents, 0),
    totalCents: sign * target,
  };
}

export const xmlEscape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const money = (cents: number) => (Math.abs(cents) / 100).toFixed(2);

export interface InvoiceInput {
  vatNumber: string;
  country: string;
  establishment: number;
  series: string;
  number: number;
  issueDate: string; // yyyy-MM-dd
  invoiceType: typeof TYPE_SALE | typeof TYPE_CREDIT;
  currency: string;
  /** 3 = cash, 5 = card / POS. */
  paymentType: 3 | 5;
  details: Detail[];
  /** The mark AADE gave the original sale, for a credit note. */
  correlatedMark?: string;
}

/** One myDATA InvoicesDoc with one retail document. Credit notes carry positive amounts, as AADE expects. */
export function invoiceXml(i: InvoiceInput): string {
  const net = i.details.reduce((a, d) => a + d.netCents, 0);
  const vat = i.details.reduce((a, d) => a + d.vatCents, 0);
  const gross = net + vat;
  const cls = (indent: string, amt: number) =>
    `${indent}<icls:incomeClassification>` +
    `<icls:classificationType>E3_561_003</icls:classificationType>` +
    `<icls:classificationCategory>category1_3</icls:classificationCategory>` +
    `<icls:amount>${money(amt)}</icls:amount></icls:incomeClassification>`;
  const rows = i.details
    .map(
      (d, n) =>
        `<invoiceDetails><lineNumber>${n + 1}</lineNumber><netValue>${money(d.netCents)}</netValue>` +
        `<vatCategory>${d.vatCategory}</vatCategory><vatAmount>${money(d.vatCents)}</vatAmount>` +
        `${cls('', d.netCents)}</invoiceDetails>`,
    )
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<InvoicesDoc xmlns="http://www.aade.gr/myDATA/invoice/v1.0" ` +
    `xmlns:icls="https://www.aade.gr/myDATA/incomeClassificaton/v1.0" ` +
    `xmlns:ecls="https://www.aade.gr/myDATA/expensesClassificaton/v1.0"><invoice>` +
    `<issuer><vatNumber>${xmlEscape(i.vatNumber)}</vatNumber><country>${xmlEscape(i.country)}</country>` +
    `<branch>${i.establishment}</branch></issuer>` +
    `<invoiceHeader><series>${xmlEscape(i.series)}</series><aa>${i.number}</aa>` +
    `<issueDate>${i.issueDate}</issueDate><invoiceType>${i.invoiceType}</invoiceType>` +
    `<currency>${xmlEscape(i.currency)}</currency>` +
    (i.correlatedMark
      ? `<correlatedInvoices>${xmlEscape(i.correlatedMark)}</correlatedInvoices>`
      : '') +
    `</invoiceHeader>` +
    `<paymentMethods><paymentMethodDetails><type>${i.paymentType}</type><amount>${money(gross)}</amount></paymentMethodDetails></paymentMethods>` +
    rows +
    `<invoiceSummary><totalNetValue>${money(net)}</totalNetValue><totalVatAmount>${money(vat)}</totalVatAmount>` +
    `<totalWithheldAmount>0.00</totalWithheldAmount><totalFeesAmount>0.00</totalFeesAmount>` +
    `<totalStampDutyAmount>0.00</totalStampDutyAmount><totalOtherTaxesAmount>0.00</totalOtherTaxesAmount>` +
    `<totalDeductionsAmount>0.00</totalDeductionsAmount><totalGrossValue>${money(gross)}</totalGrossValue>` +
    cls('', net) +
    `</invoiceSummary></invoice></InvoicesDoc>`
  );
}

export interface MydataResult {
  state: 'ACCEPTED' | 'REJECTED' | 'RETRY';
  uid?: string;
  mark?: string;
  qrUrl?: string;
  errorCode?: string;
  errorText?: string;
}

const tag = (xml: string, name: string) =>
  new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`)
    .exec(xml)?.[1]
    ?.trim();
const unescape = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/**
 * Reads AADE's ResponsesDoc for a one-document submission. `Success` with a mark
 * is accepted; a validation or syntax error is final (the document must change);
 * a technical error, an unreadable answer or an HTTP 5xx / 429 is worth retrying.
 */
export function parseResponse(httpStatus: number, body: string): MydataResult {
  if (httpStatus === 429 || httpStatus >= 500)
    return {
      state: 'RETRY',
      errorCode: String(httpStatus),
      errorText: 'AADE is not available right now.',
    };
  if (httpStatus === 401 || httpStatus === 403)
    return {
      state: 'RETRY',
      errorCode: String(httpStatus),
      errorText:
        'AADE refused the user id or subscription key. Check them in the myDATA settings.',
    };
  const status = tag(body, 'statusCode');
  if (status === 'Success') {
    const mark = tag(body, 'invoiceMark');
    if (!mark)
      return {
        state: 'RETRY',
        errorText: 'AADE answered Success without an invoice mark.',
      };
    return {
      state: 'ACCEPTED',
      mark,
      uid: tag(body, 'invoiceUid'),
      qrUrl: tag(body, 'qrUrl') && unescape(tag(body, 'qrUrl')!),
    };
  }
  const code = tag(body, 'code');
  const message = tag(body, 'message');
  if (status === 'ValidationError' || status === 'XMLSyntaxError')
    return {
      state: 'REJECTED',
      errorCode: code ?? status,
      errorText: (message && unescape(message)) || status,
    };
  return {
    state: 'RETRY',
    errorCode: code ?? status,
    errorText:
      (message && unescape(message)) ||
      'AADE gave an answer this software does not understand.',
  };
}

/** Wait before retry n (1-based): 1 min, doubling, capped at 6 hours. */
export const retryDelayMs = (attempt: number) =>
  Math.min(6 * 3_600_000, 60_000 * 2 ** Math.max(0, attempt - 1));
