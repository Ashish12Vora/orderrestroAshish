// "Scan to pay" QR codes built from the merchant's own payment id, with the
// exact amount filled in. No payment provider account or API is involved, so
// nothing confirms the money arrived: the cashier checks their bank/wallet app
// and marks the bill paid, exactly as with the original UPI QR.
//
// Pure functions, shared by the backend (receipts, public bill) and the web
// POS (checkout, customer display). One scheme per payment system:
//   UPI   India      upi:// deep link (NPCI linking spec)
//   PIX   Brazil     EMV "BR Code" (Banco Central do Brasil Manual do BR Code)
//   EPC   SEPA euro  EPC069-12 "GiroCode" credit-transfer QR (European Payments Council)
//   QRIS  Indonesia  EMV QRIS: the merchant's static QRIS turned into an
//                    amount-bearing one (tag 01 "11"->"12", tag 54 amount, new CRC)

export type QrScheme = "UPI" | "PIX" | "EPC" | "QRIS";

export interface QrSchemeInfo {
  scheme: QrScheme;
  label: string;
  /** Countries (ISO 3166-1) where customers can actually pay with it. */
  countries: string[];
  /** The only currency the QR can carry. */
  currency: string;
  accountLabel: string;
  accountHelp: string;
  accountPlaceholder: string;
}

export const QR_SCHEMES: QrSchemeInfo[] = [
  {
    scheme: "UPI",
    label: "UPI",
    countries: ["IN"],
    currency: "INR",
    accountLabel: "UPI id",
    accountHelp: "Your UPI id (VPA), like name@bank.",
    accountPlaceholder: "name@okbank",
  },
  {
    scheme: "PIX",
    label: "Pix",
    countries: ["BR"],
    currency: "BRL",
    accountLabel: "Pix key",
    accountHelp:
      "Your Pix key: CPF/CNPJ, email, phone with +55, or the random key from your bank app.",
    accountPlaceholder: "you@example.com",
  },
  {
    scheme: "EPC",
    label: "SEPA bank transfer (GiroCode)",
    countries: [
      "DE",
      "FR",
      "IT",
      "ES",
      "NL",
      "AT",
      "BE",
      "IE",
      "PT",
      "FI",
      "LU",
      "GR",
      "SK",
      "SI",
      "EE",
      "LV",
      "LT",
      "MT",
      "CY",
      "HR",
    ],
    currency: "EUR",
    accountLabel: "IBAN",
    accountHelp:
      "The IBAN that receives the money. Customers scan with their banking app (most European banks support it).",
    accountPlaceholder: "DE89 3704 0044 0532 0130 00",
  },
  {
    scheme: "QRIS",
    label: "QRIS",
    countries: ["ID"],
    currency: "IDR",
    accountLabel: "Your static QRIS code text",
    accountHelp:
      "Decode the QRIS sticker from your bank or payment provider with any QR reader and paste the text (it starts with 000201). OrderRestro adds the amount to it.",
    accountPlaceholder: "00020101021126...",
  },
];

export function qrSchemesFor(
  country: string | null | undefined,
  currency: string | null | undefined,
): QrSchemeInfo[] {
  const c = (country ?? "").toUpperCase();
  const cur = (currency ?? "").toUpperCase();
  return QR_SCHEMES.filter(
    (s) => s.countries.includes(c) && s.currency === cur,
  );
}

export interface QrConfig {
  scheme: QrScheme;
  /** UPI id / Pix key / IBAN / static QRIS text. */
  account: string;
  payeeName?: string | null;
  /** Pix only; the BR Code requires a merchant city. */
  payeeCity?: string | null;
}

export interface QrRequest {
  currency: string;
  amount: number;
  /** Short text shown in the payer's app, e.g. "Order 142". */
  note?: string;
  /** Pix transaction id; letters and digits only. */
  ref?: string;
}

// ---- helpers --------------------------------------------------------------

const ascii = (s: string, max: number) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "")
    .trim()
    .slice(0, max);

const tlv = (id: string, value: string) =>
  `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) as used by EMV QR and Pix. */
export function crc16(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function parseTlv(s: string): [string, string][] | null {
  const out: [string, string][] = [];
  let i = 0;
  while (i < s.length) {
    if (i + 4 > s.length) return null;
    const id = s.slice(i, i + 2);
    const len = Number(s.slice(i + 2, i + 4));
    if (
      !/^\d{2}$/.test(id) ||
      !Number.isInteger(len) ||
      !/^\d{2}$/.test(s.slice(i + 2, i + 4))
    )
      return null;
    if (i + 4 + len > s.length) return null;
    out.push([id, s.slice(i + 4, i + 4 + len)]);
    i += 4 + len;
  }
  return out;
}

export function isValidIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

const amountText = (amount: number, decimals: number) =>
  amount.toFixed(decimals);

// ---- per-scheme builders ----------------------------------------------------

function upi(cfg: QrConfig, r: QrRequest): string | null {
  if (r.currency !== "INR") return null;
  const q = new URLSearchParams();
  if (cfg.payeeName) q.set("pn", cfg.payeeName.slice(0, 60));
  if (r.amount > 0) q.set("am", amountText(r.amount, 2));
  q.set("cu", "INR");
  if (r.note) q.set("tn", r.note.slice(0, 60));
  // No `tr` (rejects personal/static ids), literal "@" and %20 for spaces: see apps/web/lib/upi.ts.
  const rest = q.toString().replace(/\+/g, "%20");
  return `upi://pay?pa=${cfg.account.trim()}${rest ? "&" + rest : ""}`;
}

function pix(cfg: QrConfig, r: QrRequest): string | null {
  if (r.currency !== "BRL") return null;
  const key = cfg.account.trim();
  if (!key || key.length > 77) return null;
  const txid = (r.ref ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const account = tlv("00", "br.gov.bcb.pix") + tlv("01", key);
  const body =
    tlv("00", "01") +
    tlv("01", "11") +
    tlv("26", account) +
    tlv("52", "0000") +
    tlv("53", "986") +
    (r.amount > 0 ? tlv("54", amountText(r.amount, 2)) : "") +
    tlv("58", "BR") +
    tlv(
      "59",
      ascii(cfg.payeeName || "Restaurant", 25).toUpperCase() || "RESTAURANT",
    ) +
    tlv("60", ascii(cfg.payeeCity || "BRASIL", 15).toUpperCase() || "BRASIL") +
    tlv("62", tlv("05", txid)) +
    "6304";
  return body + crc16(body);
}

function epc(cfg: QrConfig, r: QrRequest): string | null {
  if (r.currency !== "EUR" || !isValidIban(cfg.account)) return null;
  const iban = cfg.account.replace(/\s+/g, "").toUpperCase();
  const name = (cfg.payeeName || "Restaurant").slice(0, 70);
  return [
    "BCD",
    "002",
    "1",
    "SCT",
    "", // BIC is optional inside the EEA since version 002
    name,
    iban,
    r.amount > 0 ? `EUR${amountText(r.amount, 2)}` : "",
    "",
    "",
    (r.note ?? "").slice(0, 140),
  ].join("\n");
}

function qris(cfg: QrConfig, r: QrRequest): string | null {
  if (r.currency !== "IDR") return null;
  const fields = parseTlv(cfg.account.trim());
  if (!fields || !fields.some(([id, v]) => id === "00" && v === "01"))
    return null;
  const kept = fields.filter(
    ([id]) => id !== "01" && id !== "54" && id !== "63",
  );
  if (r.amount > 0)
    kept.push(["54", amountText(r.amount, Number.isInteger(r.amount) ? 0 : 2)]);
  kept.push(["01", r.amount > 0 ? "12" : "11"]);
  kept.sort((a, b) => Number(a[0]) - Number(b[0]));
  const body = kept.map(([id, v]) => tlv(id, v)).join("") + "6304";
  return body + crc16(body);
}

/** The text to encode in the QR, or null if this config cannot make one for this bill. */
export function buildQrPayload(cfg: QrConfig, r: QrRequest): string | null {
  const request = { ...r, currency: r.currency.toUpperCase() };
  switch (cfg.scheme) {
    case "UPI":
      return upi(cfg, request);
    case "PIX":
      return pix(cfg, request);
    case "EPC":
      return epc(cfg, request);
    case "QRIS":
      return qris(cfg, request);
    default:
      return null;
  }
}

/** Error text for a bad account value, or null when it looks usable. */
export function validateQrAccount(
  scheme: QrScheme,
  account: string,
): string | null {
  const a = account.trim();
  if (!a) return "Required";
  switch (scheme) {
    case "UPI":
      return /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/.test(a)
        ? null
        : "Enter a valid UPI id like name@bank";
    case "PIX":
      return a.length <= 77 && !/\s/.test(a)
        ? null
        : "Enter your Pix key without spaces";
    case "EPC":
      return isValidIban(a)
        ? null
        : "That IBAN is not valid (check the digits)";
    case "QRIS": {
      const f = parseTlv(a);
      return f &&
        f.some(([id, v]) => id === "00" && v === "01") &&
        a.slice(-8, -4) === "6304" &&
        crc16(a.slice(0, -4)) === a.slice(-4).toUpperCase()
        ? null
        : "That is not a valid QRIS code (it must start with 000201 and pass its checksum)";
    }
    default:
      return "Unknown scheme";
  }
}

// ---- a restaurant's own QR setup --------------------------------------------

export interface RestaurantQrConfig {
  currency: string;
  upiVpa?: string | null;
  upiPayeeName?: string | null;
  qrScheme?: string | null;
  qrAccount?: string | null;
  qrPayeeCity?: string | null;
  name: string;
}

/** The scheme + account this restaurant collects with, or null if none is set up. */
export function qrConfigOf(r: RestaurantQrConfig): QrConfig | null {
  const payeeName = r.upiPayeeName || r.name;
  if (r.qrScheme && r.qrScheme !== "UPI" && r.qrAccount?.trim()) {
    return {
      scheme: r.qrScheme as QrScheme,
      account: r.qrAccount,
      payeeName,
      payeeCity: r.qrPayeeCity,
    };
  }
  // Legacy and India: a UPI id is all that was ever needed.
  if ((!r.qrScheme || r.qrScheme === "UPI") && r.upiVpa?.trim()) {
    return { scheme: "UPI", account: r.upiVpa, payeeName };
  }
  return null;
}

