import {
  QR_SCHEMES,
  buildQrPayload,
  qrConfigOf,
  type RestaurantQrConfig,
} from '@nodedr-restaurant/types';

// UPI deep link per the NPCI linking spec (same format as apps/web/lib/upi.ts).
// Scanning the QR opens any UPI app with the payee and the exact amount filled.
export function buildUpiUri(opts: {
  vpa: string;
  name?: string | null;
  amount: number;
  note?: string;
  ref?: string;
}): string {
  const q = new URLSearchParams();
  if (opts.name) q.set('pn', opts.name.slice(0, 60));
  if (opts.amount > 0) q.set('am', opts.amount.toFixed(2));
  q.set('cu', 'INR');
  if (opts.note) q.set('tn', opts.note.slice(0, 60));
  // No `tr`: a transaction reference makes UPI apps reject personal and
  // static-QR merchant ids ("bank name can't load"). The payee id keeps its
  // literal "@" - some apps fail to read "%40" - and spaces are %20, not "+".
  const rest = q.toString().replace(/\+/g, '%20');
  return `upi://pay?pa=${opts.vpa.trim()}${rest ? '&' + rest : ''}`;
}

export interface ReceiptUpi {
  /** upi://pay link for the amount still due. */
  uri: string;
  amountText: string;
  payee: string | null;
}

/**
 * The "scan to pay" block for a bill that is not paid yet. Null when the
 * restaurant has no UPI id configured, when the bill is already paid, or
 * when nothing is due.
 */
export function upiForBill(opts: {
  vpa: string | null | undefined;
  payeeName: string | null | undefined;
  orderNumber: string;
  balanceDue: number;
  isProvisional: boolean;
  currency: string;
}): ReceiptUpi | null {
  const vpa = opts.vpa?.trim();
  if (
    opts.currency.toUpperCase() !== 'INR' ||
    !vpa ||
    !opts.isProvisional ||
    !(opts.balanceDue > 0)
  )
    return null;
  return {
    uri: buildUpiUri({
      vpa,
      name: opts.payeeName,
      amount: opts.balanceDue,
      note: `Order ${opts.orderNumber}`,
      ref: opts.orderNumber,
    }),
    amountText: `Rs ${opts.balanceDue.toFixed(2)}`,
    payee: opts.payeeName?.trim() || null,
  };
}

// ---- Any country's local QR (Pix, SEPA/EPC, QRIS, UPI) ---------------------

export interface ReceiptQr extends ReceiptUpi {
  label: string;
}

/**
 * The "scan to pay" block for a bill that is not paid yet, for whichever QR
 * scheme the restaurant uses. Null when none is configured, when the scheme
 * cannot carry this currency, when the bill is paid or nothing is due.
 */
export function qrForBill(opts: {
  restaurant: RestaurantQrConfig;
  orderNumber: string;
  balanceDue: number;
  isProvisional: boolean;
}): ReceiptQr | null {
  const cfg = qrConfigOf(opts.restaurant);
  if (!cfg || !opts.isProvisional || !(opts.balanceDue > 0)) return null;
  const currency = opts.restaurant.currency.toUpperCase();
  const uri = buildQrPayload(cfg, {
    currency,
    amount: opts.balanceDue,
    note: `Order ${opts.orderNumber}`,
    ref: opts.orderNumber,
  });
  if (!uri) return null;
  const info = QR_SCHEMES.find((s) => s.scheme === cfg.scheme);
  return {
    uri,
    label: info?.label ?? cfg.scheme,
    amountText: `${currency === 'INR' ? 'Rs' : currency} ${opts.balanceDue.toFixed(2)}`,
    payee: cfg.payeeName?.trim() || null,
  };
}
