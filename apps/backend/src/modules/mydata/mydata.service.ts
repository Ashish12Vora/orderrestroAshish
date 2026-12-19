/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- fiskaltrust API responses are untyped JSON payloads */
/**
 * mydata.service.ts — myDATA Belegsignierung via fiskaltrust CloudCashbox (Greece)
 *
 * Ruft die fiskaltrust CloudCashbox SaaS REST-API auf, um jeden Kassenbeleg
 * an AADE myDATA zu übermitteln (gesetzlich vorgeschriebene Echtzeit-Übermittlung).
 * Die API gibt MARK, UID, Authentication Code und QR-Code-URL zurück.
 *
 * Architektur (parallel zu verifactu.service.ts ES):
 *   - recordPaidOrder(): wird in derselben Prisma-Transaktion wie der Checkout
 *     aufgerufen (atomic — eine nicht signierte bezahlte Bestellung gibt es nicht)
 *   - Der fiskale Record wird in der DB gespeichert (MyDataReceipt Tabelle)
 *   - Die Übermittlung erfolgt asynchron nach Commit (wie AEAT)
 *   - Bei Ausfall der CloudCashbox: Retry-Cron alle 5 Minuten
 *
 * HTTP: native fetch (Node 18+, built-in). Kein @nestjs/axios — verifactu
 * nutzt ebenfalls native node:https, das Projekt hat keine axios-Dependency.
 *
 * fiskaltrust PosSystem API v2 für Griechenland:
 *   POST /v2/sign       — Beleg signieren + an myDATA übermitteln
 *                         (auch Storno: Void-Receipt-Case via /v2/sign)
 *   POST /v2/echo       — Connectivity-Check
 *
 * Auth (PosSystem API v2-Modell): Header x-cashbox-id, x-cashbox-accesstoken,
 * x-operation-id (Idempotency-Key, pro Beleg/Operation frisch).
 *
 * CloudCashbox URL:
 *   Sandbox:     https://pos-api-sandbox.fiskaltrust.cloud
 *   Produktion:  https://pos-api.fiskaltrust.cloud
 *
 * Env-Konfiguration:
 *   MYDATA_ENABLED       — "true" aktiviert das Modul
 *   MYDATA_PROVIDER_URL  — CloudCashbox Basis-URL (sandbox oder produktion);
 *                          eine /v2/<cashboxId>-Komponente im Pfad wird ignoriert
 *   MYDATA_CASHBOX_ID   — (optional) explizite CashBox-ID; sonst wird die GUID
 *                          aus MYDATA_PROVIDER_URL oder der VAT-Wert genutzt
 *   MYDATA_API_KEY       — CashBox Access Token (aus kds-app-secret)
 *   MYDATA_VAT_NUMBER    — USt-IdNr des Restaurants (ELXXXXXXXXX)
 *
 * Signature Items (ftSignatures in der Response):
 *   001 PosReceipt              — QR-Code URL (digital receipt)
 *   012 UniqueDocumentIdentifier — Μοναδικός αριθμός παραστατικού
 *   013 Uid                     — invoiceUid (myDATA hash)
 *   014 Mark                    — invoiceMark (AADE Registrierungsnummer)
 *   015 AuthenticationCode      — Verifizierungs-Code
 *   011 ProviderSignature       — Provider-Footer (nur Route 1: licensed provider)
 *   016 TransmissionFailure     — Verbindungsverlust-Hinweis (drucken!)
 *
 * License: AGPL-3.0-only (same as EstiasiPOS)
 */

import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { GREEK_VAT_RATES as SHARED_GREEK_VAT_RATES } from '@estiasipos-restaurant/types';
import { AuditService } from '../../audit/audit.service';
import { encryptionKeyMaterial } from '../../common/crypto/key-material';
import { PrismaService } from '../../prisma/prisma.service';
import { addDaysToDate, localDate, localMinuteAndDay } from '../../common/time';

type Tx = Prisma.TransactionClient;

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * fiskaltrust PosSystem API v2 — Request body for POST /v2/pos
 *
 * Greek receipt cases use ftReceiptCase with country code GR (0x4752).
 * The base cases for retail receipts:
 *   0x4752_2000_0000_0001 — POS receipt (retail sales, 11.1)
 *   0x4752_2000_0000_0002 — Payment transfer receipt (8.4)
 *
 * Charge item cases (ftChargeItemCase) carry the Greek VAT rate in the
 * low nibble (V): 3 = Normal (24%), 1 = Discounted-1, 2 = Discounted-2,
 * 4 = Super-reduced-1, 5 = Super-reduced-2, 7 = Zero, 8 = Not taxable.
 * The Service (S) nibble: 1 = Delivery (goods), 2 = Service, 3 = Tip.
 *
 * Pay item cases (ftPayItemCase) carry the country code and payment method.
 *
 * Source: https://docs.fiskaltrust.cloud/docs/poscreators/middleware-doc/greece/reference-tables/ftchargeitemcase
 */
interface FtPosRequest {
  ftCashBoxID: string;
  ftQueueID?: string; // optional routing instruction (null in v2 when unset)
  ftPosSystemId?: string; // identifies the POS software — checked by Portal basic receipt validation
  cbTerminalID: string;
  cbReceiptReference: string;
  cbReceiptMoment: string; // ISO 8601
  // PosSystem API v2 names this field ftReceiptCase (uint64). The v0 name
  // cbReceiptCase is not part of the v2 model: sending it leaves ftReceiptCase
  // at its default 0, which the Portal validation reports as "ReceiptCase
  // invalid" for every receipt.
  ftReceiptCase: bigint;
  // v0's cbReceiptAmounts[] array does not exist in v2 — the request carries
  // one optional gross total instead.
  cbReceiptAmount?: number;
  cbChargeItems?: FtChargeItem[];
  cbPayItems?: FtPayItem[];
  cbArea?: string; // table number for restaurant orders (8.6)
  cbCustomer?: FtCustomer;
  // References the original receipt of this queue. A refund of a paid sale must
  // carry it: the Middleware then transmits the original MARK as
  // correlatedInvoices / multipleConnectedMarks, which is what myDATA needs to
  // link a correction to the document it corrects.
  // Source: GR data-structures → ftReceiptCaseData.GR.PreviousReceiptReference
  cbPreviousReceiptReference?: string;
  // Market-specific receipt payload. For GR refunds it carries the MARK of the
  // document being reversed (PreviousReceiptReference.invoiceMark).
  ftReceiptCaseData?: unknown;
}

interface FtAmount {
  ftAmount: number;
  ftTaxCR?: number; // VAT category code (myDATA VAT category)
}

interface FtChargeItem {
  // v2 ChargeItem requires Quantity, Description, Amount and VATRate.
  // Amount defaults to 0 when omitted — that is why v0-style ftChargeAmount
  // payloads showed 0 EUR for every receipt in the ReceiptJournal.
  Quantity: number;
  Description: string;
  Amount: number;
  VATRate: number;
  Position?: number;
  ftChargeItemCase?: bigint; // carries VAT rate + service type
  ftChargeItemCaseData?: unknown;
}

interface FtPayItem {
  Description: string;
  Amount: number;
  Position?: number;
  ftPayItemCase?: bigint;
  /**
   * Greek interconnected-terminal data (A.1155/2023): provider signature and
   * AADE transaction id. Generic `aadeSignatureData` shape — the Middleware
   * reads the names case-insensitively and transmits both with the document.
   * Source: GR reference table ftpayitemcase, "ftPayItemCaseData for terminal
   * payments".
   */
  ftPayItemCaseData?: {
    aadeSignatureData: {
      aadeProviderSignature: string;
      aadeTransactionId: string;
    };
  };
}

interface FtCustomer {
  CustomerCountry?: string; // GR, EL, EU, or ISO code
  CustomerName?: string;
  CustomerZip?: string;
  CustomerCity?: string;
  CustomerStreet?: string;
  // Greek AFM. Required by myDATA for invoices (B2B) and read for the
  // counterpart of a document; a business customer is identified by it.
  CustomerVATId?: string;
}

/**
 * fiskaltrust PosSystem API v2 — Response
 *
 * NOTE: ftReceiptCase and ftSignatureType are Int64 in the fiskaltrust API.
 * JSON.parse may lose precision on these fields. We handle that by
 * matching signatures also by caption (human-readable text) as fallback.
 */
interface FtPosResponse {
  ftCashBoxID: string;
  ftQueueID: string;
  // v2: ID is a UUID string, not the v0 integer of ftReceiptJournal.
  ftQueueItemID: string;
  ftQueueRow: number;
  /** Printable receipt identification, e.g. "ft2BC#685". */
  ftReceiptIdentification?: string;
  /** UTC moment the middleware processed the receipt. */
  ftReceiptMoment?: string;
  ftSignatures: FtSignature[];
  // v2 returns the state as a uint64. Declared as a string here because the
  // digits must not pass through a JS number: 0x4752200000000000 (READY) is
  // logged as …246000 instead of …246080, which makes a healthy queue look like
  // it carries an error flag.
  ftState?: string;
  ftStateData?: string;
  // The middleware echoes the processed line items. They carry the amounts it
  // actually booked, which is our only server-side proof of what the
  // ReceiptJournal displays.
  ftChargeItems?: Array<{
    description?: string;
    amount?: number;
    vatRate?: number;
  }>;
  ftPayItems?: Array<{ description?: string; amount?: number }>;
}

interface FtSignature {
  ftSignatureType: number;
  // v2 spells these lower-case; older payloads use the C# property names.
  ftSignature?: string;
  data?: string;
  ftSignatureCaption?: string;
  caption?: string;
  ftSignatureFormat: number; // 1 = QR, 2 = Text, 3 = Base64
}

/** Parsed signature items for receipt printing */
export interface ReceiptMyData {
  qrCodeUrl: string; // PosReceipt (001) — digital receipt URL → QR on bon
  mark: string; // invoiceMark (014) — AADE registration number
  uid: string; // invoiceUid (013) — myDATA hash
  authenticationCode: string; // (015) — verification code
  uniqueDocumentIdentifier: string; // (012) — Μοναδικός αριθμός παραστατικού
  /** Printable receipt identification from v2 ("ft2BC#685"); '' when absent. */
  receiptIdentification: string;
  /** Queue item UUID from v2; '' when absent — key for the Portal receipt link. */
  queueItemId: string;
  /** Queue row the receipt was journalled at; null when absent. */
  queueRow: number | null;
  /** v0-only receipt number; always 0 on v2 responses. */
  receiptNumber: number;
  timestamp: string; // ftReceiptMoment
  /** v0-only hash; always '' on v2 responses (v2 has no receipt hash). */
  hash: string;
  transmissionFailure: boolean; // (016) — connection loss flag
  providerFooter: string | null; // (011) — provider legal name (Route 1 only)
  sandbox: boolean;
}

// ─── Greek-specific constants (BigInt — Int64, not safe in Number) ────────────

// Country code GR in hex (ASCII 'G'=0x47, 'R'=0x52) → bytes 8-7 of ftReceiptCase
const COUNTRY_GR = 0x4752000000000000n;

// Receipt cases — version 2, POS receipt (retail sale, myDATA 11.1)
// Format: CCCC_vlll_gggg_txcc
//   CCCC = country (0x4752 = "GR"), v = 2, then llll/gggg flags, txcc = type+case
// The version nibble sits in bits 61-64 (0x0000_2000_0000_0000). A mask of
// 0x2000_0000_0000_0000 instead sets bit 62 and corrupts the country code
// (0x4752 | 0x2000 becomes 0x6752), which fiskaltrust rejects as an invalid
// ReceiptCase.
const RECEIPT_CASE_POS_RECEIPT = COUNTRY_GR | 0x0000200000000001n;

// Cash movement without a sale: a payment transfer, not turnover. One charge
// item of type A "Cash transfer" (not taxable, V=8) plus a cash pay item of
// the same signed amount; the item marks the money as moved, not sold.
// Source: docs.fiskaltrust.cloud .../cash-register-integration/cash-drawer-movements
const RECEIPT_CASE_PAYMENT_TRANSFER = COUNTRY_GR | 0x0000200000000002n;
const CHARGE_ITEM_CASE_CASH_TRANSFER = COUNTRY_GR | 0x00002000000000a8n;

// DailyOperations closing receipts (type 2, case 2010-2013). fiskaltrust expects
// the POS to send a daily closing for every queue; monthly and yearly closings
// build on it. Greece accepts 2001-2013 as no-ops — no myDATA document is
// created — but the Middleware still journals and chains the receipt, and the
// queue's report depends on it being sent.
// Source: docs.fiskaltrust.cloud .../cash-register-integration (Closing
// Receipts) and .../greece/reference-tables/ftreceiptcase (Table 3).
const RECEIPT_CASE_DAILY_CLOSING = COUNTRY_GR | 0x0000200000002011n;
const RECEIPT_CASE_MONTHLY_CLOSING = COUNTRY_GR | 0x0000200000002012n;
const RECEIPT_CASE_YEARLY_CLOSING = COUNTRY_GR | 0x0000200000002013n;

// Correction flags live in the global tagging section gggg (bits 16-19) of
// every case value. Receipt level: IsVoid 0x0004 reverses a receipt where
// neither goods nor money changed hands, IsReturn/IsRefund 0x0100 reverses an
// already paid sale as a NEW business case.
// Source: docs.fiskaltrust.cloud/.../general/reference-tables — PosReceipt
// (Invoice only) flags, and general/cash-register-integration/refunds-and-voids.
const RECEIPT_FLAG_IS_VOID = 0x0004n;
const RECEIPT_FLAG_IS_RETURN = 0x0100n;

// Refund of an already paid sale: POS receipt type plus IsReturn/IsRefund,
// which myDATA reports as document type 11.4. The original sale stays on record.
const RECEIPT_CASE_REFUND =
  COUNTRY_GR | 0x0000200000000000n | (RECEIPT_FLAG_IS_RETURN << 16n) | 0x0001n;

// Void of a POS receipt that was never paid (technical problem). A paid sale
// must never use this — the documentation is explicit that void misrepresents
// a completed business case.
const RECEIPT_CASE_VOID =
  COUNTRY_GR | 0x0000200000000000n | (RECEIPT_FLAG_IS_VOID << 16n) | 0x0001n;

// ftChargeItemCase: CCCC_vlll_gggg_NNSV
//   V (lowest nibble) = VAT rate code, S (second nibble) = type of service,
//   NN (bits 8-15) = nature of VAT (00 = usual VAT applies)
//   S=1 (delivery/supply of goods) therefore sets 0x10.
//
// V must be set explicitly. Leaving it 0 ("Unknown VAT rate") is rejected:
//   "The VAT Rate 7 with VAT type 0x0000-Unknown of ChargeItem with the case
//    4752200000000010 is not supported."
// The V nibble carries a rate *code*, so it is derived from the percentage here.
// Source: docs.fiskaltrust.cloud/.../greece/reference-tables/ftchargeitemcase
const CHARGE_ITEM_BASE = COUNTRY_GR | 0x0000200000000010n; // v=2, NN=00, S=1, V=0 (V is OR-ed in per line)
const VAT_DISCOUNTED_1 = 1n; // Discounted-1 VAT rate (13%)
const VAT_DISCOUNTED_2 = 2n; // Discounted-2 VAT rate (6%)
const VAT_NORMAL = 3n; // Normal VAT rate (24%)
const VAT_SUPER_REDUCED = 4n; // Super-reduced-1 VAT rate (4%)
const VAT_ZERO = 7n; // Zero VAT rate (0%)

/**
 * Greek VAT percentage -> fiskaltrust V rate code.
 *
 * Derived from the middleware's own rejections rather than guessed:
 *   "VATRate '6' with Type of VAT 0x...0004 is invalid" proves V=4 is 4%,
 *   not 6%, which pins the super-reduced code.
 * The remaining codes follow the documented order Discounted-1, Discounted-2,
 * Normal: 13% -> 1, 6% -> 2, 24% -> 3. Island rates (17% standard, 9%
 * reduced) map onto the same reduced slots.
 */
const VAT_CODE_BY_RATE = new Map<number, bigint>([
  [24, VAT_NORMAL], // standard
  [17, VAT_NORMAL], // island standard
  [13, VAT_DISCOUNTED_1], // reduced
  [9, VAT_DISCOUNTED_1], // island reduced
  [6, VAT_DISCOUNTED_2], // super-reduced
  [4, VAT_SUPER_REDUCED], // island super-reduced
  [0, VAT_ZERO],
]);

/**
 * VAT rates in force in Greece — the shared list from @estiasipos-restaurant/types,
 * as a Set for O(1) lookups here.
 *
 * One list for menu validation, CSV import and this submit guard, so a rate the
 * menu happily accepts can never be one this guard rejects (or vice versa).
 * A rate outside it can never be fiscalised in Greece, and fiskaltrust only
 * reports that after a full submit round-trip — which burns retries and hides
 * the real cause, namely wrong article data.
 */
const GREEK_VAT_RATES = new Set<number>(SHARED_GREEK_VAT_RATES);

// ftPayItemCase: CCCC_vlll_gggg_xxPP — PP is the payment type byte
//   01 = cash, 04 = POS/e-POS (card terminal), 0A = bank transfer (IRIS)
// Source: docs.fiskaltrust.cloud/.../greece/reference-tables/ftpayitemcase
const PAY_CASH = COUNTRY_GR | 0x0000200000000001n; // PP=01 cash
const PAY_CARD = COUNTRY_GR | 0x0000200000000004n; // PP=04 POS/e-POS
// PP=0A "Default maps to Domestic payments. Description == 'IRIS' maps to IRIS.
// Description == 'RF code payment (Web banking)' maps to Web banking."
// The description is what selects the sub-type, so the pay item must carry
// Description "IRIS" — a bare PP=0A would land on the generic domestic
// default, not on the IRIS payment type 8 that myDATA expects.
// Source: GR reference table ftpayitemcase — Table 2 (PP=0A).
const PAY_IRIS = COUNTRY_GR | 0x000020000000000an; // PP=0A bank transfer / IRIS

// Tip: Type of Service S=3 with V=8 (Not Taxable) — a tip is employee money,
// not taxable turnover, so it must travel as its own charge item instead of
// silently inflating the pay-side balance. Source: GR reference table
// ftchargeitemcase — Table 2 (S=3: "Tip ... For Employee use V=8, Not
// Taxable") and Table 1 (V=8 Not Taxable).
// Format CCCC_vlll_gggg_NNSV: NN=00, S=3 (0x30), V=8 (0x8) -> low byte 0x38.
const CHARGE_ITEM_CASE_TIP = COUNTRY_GR | 0x0000200000000038n;

// Global flag (gggg) marking a charge item as a discount line (= 0x0004 at
// hex positions 9-12, i.e. bits 16-19). A discount is a negative amount on the
// same VAT rate as the discounted lines.
// Source: docs.fiskaltrust.cloud/.../greece/reference-tables/ftchargeitemcase Table 4
const DISCOUNT_FLAG = 0x0000000000040000n;

// Charge and pay item flag (gggg) marking an item as returned: "Quantity and
// amount are inverted, related to the original item." Only the items actually
// handed back carry it; that is what separates a partial refund from a full one.
// Source: .../greece/reference-tables/ftchargeitemcase and ftpayitemcase Table 4
const ITEM_RETURN_FLAG = 0x0000000000020000n;

const BATCH = 100;
const API_TIMEOUT = 15_000; // CloudCashbox may take time for myDATA round-trip
const MAX_RETRIES = 10; // before a PENDING receipt moves to FAILED

// Shapes of the Web-UI settings payload (GET/PUT /v1/mydata/settings).
// The access token never round-trips to the frontend: GET returns only the
// hasToken flag plus a masked hint, and a PUT token REPLACES the stored one.
export interface MyDataSettingsView {
  enabled: boolean;
  cashboxId: string | null;
  hasToken: boolean;
  tokenHint: string | null; // e.g. "...e9f2" — first/last chars, never the secret
  providerUrl: string | null; // null = env fallback in effect
  effectiveProviderUrl: string;
  queueId: string | null;
  vatNumber: string | null;
  sandbox: boolean;
}

export interface MyDataSettingsUpdate {
  enabled: boolean;
  cashboxId: string;
  accessToken: string;
  providerUrl?: string | null;
  queueId?: string | null;
  vatNumber?: string | null;
}

/** Runtime credential set resolved for one branch (DB row first, env fallback). */
interface ResolvedMyDataConfig {
  s: {
    enabled: boolean;
    accessTokenEncrypted: Uint8Array<ArrayBuffer> | null;
  } | null;
  providerUrl: string;
  cashboxId: string;
  accessToken?: string;
  queueId?: string;
  vatNumber: string;
}

// ─── Signature matching helpers ──────────────────────────────────────────────

/**
 * Normalises stored terminal data (provider signature + AADE transaction id)
 * for one payment into the generic `aadeSignatureData` shape the Middleware
 * reads case-insensitively from ftPayItemCaseData.
 *
 * Three shapes reach this function, and all of them must survive:
 *
 *   - the `payments.aadeSignatureData` column: a JSON *string* of
 *     `{ aadeProviderSignature, aadeTransactionId }` (written by checkout);
 *   - the queued `payItems` entry written by recordPaidOrder, which already
 *     holds the parsed wrapper `{ aadeSignatureData: { … } }` as an object;
 *   - nothing at all, for cash and for older rows.
 *
 * The object form used to be dropped because this only accepted a string,
 * so every CARD/IRIS receipt was submitted without the signature A.1155/2023
 * requires. Corrupt rows still return undefined — one bad row must never
 * abort a batch — but a well-formed stored object is no longer treated as
 * corrupt.
 */
function parseAadeSignatureData(
  raw: unknown,
): FtPayItem['ftPayItemCaseData'] | undefined {
  if (raw === null || raw === undefined) return undefined;

  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length === 0) return undefined;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;

  // Unwrap the already-normalised wrapper written into the queued pay item.
  const wrapper = (parsed as Record<string, unknown>).aadeSignatureData;
  const rec = (
    typeof wrapper === 'object' && wrapper !== null ? wrapper : parsed
  ) as Record<string, unknown>;

  const aadeProviderSignature = rec.aadeProviderSignature;
  const aadeTransactionId = rec.aadeTransactionId;
  if (
    typeof aadeProviderSignature !== 'string' ||
    aadeProviderSignature.length === 0
  )
    return undefined;
  if (typeof aadeTransactionId !== 'string' || aadeTransactionId.length === 0)
    return undefined;
  return { aadeSignatureData: { aadeProviderSignature, aadeTransactionId } };
}

/** Spreadable form: `{ ftPayItemCaseData }` or `{}` when the row is corrupt. */
function terminalCaseData(raw: unknown): {
  ftPayItemCaseData?: FtPayItem['ftPayItemCaseData'];
} {
  const parsed = parseAadeSignatureData(raw);
  return parsed ? { ftPayItemCaseData: parsed } : {};
}

/**
 * Reads the stored `payItems` JSON column back into FtPayItem objects.
 * Rows were written with `ftPayItemCase` stringified, so a bigint comes
 * back as a string that must be normalised; corrupt shapes return an empty
 * list and the caller falls back to the passed method.
 */
function safeParsePayItems(raw: unknown): FtPayItem[] {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: FtPayItem[] = [];
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.Description !== 'string' || typeof rec.Amount !== 'number')
      continue;
    out.push({
      Description: rec.Description,
      Amount: rec.Amount,
      ...(rec.Position !== undefined
        ? { Position: rec.Position as number }
        : {}),
      ...(rec.ftPayItemCase !== undefined && rec.ftPayItemCase !== null
        ? { ftPayItemCase: BigInt(rec.ftPayItemCase as string | number) }
        : {}),
      ...(rec.ftPayItemCaseData !== undefined && rec.ftPayItemCaseData !== null
        ? {
            ftPayItemCaseData:
              rec.ftPayItemCaseData as FtPayItem['ftPayItemCaseData'],
          }
        : {}),
    });
  }
  return out;
}

/**
 * Match a signature by its SignatureCase (low 12 bits of ftSignatureType).
 *
 * fiskaltrust returns ftSignatureType as a country-coded Int64
 * (e.g. 0x4752000000000014 for invoiceMark). The low 12 bits (sss)
 * identify the signature kind. We use bitwise on the number — if
 * precision was lost in JSON.parse, we fall back to caption matching.
 *
 * Source: docs.fiskaltrust.cloud/.../ftsignaturetype Table 3
 */
function matchSigByCase(
  sigs: FtSignature[],
  sss: number,
): FtSignature | undefined {
  return sigs.find((s) => (s.ftSignatureType & 0xfff) === sss);
}

function matchSigByCaption(
  sigs: FtSignature[],
  captionIncludes: string,
): FtSignature | undefined {
  return sigs.find((s) =>
    s.ftSignatureCaption?.toLowerCase().includes(captionIncludes.toLowerCase()),
  );
}

// ─── Service ──────────────────────────────────────────────────────────────────

@Injectable()
export class MyDataService {
  private readonly logger = new Logger(MyDataService.name);
  private sending = false;
  private closing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  // ─── Credential encryption (AES-256-GCM, same scheme as the Verifactu ──────
  // certificate: VERIFACTU_KEY/…-derived key, key derived per purpose) ─────────

  private get cryptoKey(): Buffer {
    const material = encryptionKeyMaterial(this.config, 'MYDATA_KEY');
    return createHash('sha256').update(`mydata:${material}`).digest();
  }

  private sealToken(plain: string): Uint8Array<ArrayBuffer> {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.cryptoKey, iv);
    c.setAAD(Buffer.from('MyDataSettings:accessToken'));
    const out = Buffer.concat([
      iv,
      c.update(Buffer.from(plain, 'utf8')),
      c.final(),
      // The auth tag is only available after final() — calling it earlier
      // throws "Invalid state for operation getAuthTag".
      c.getAuthTag(),
    ]);
    // Prisma Bytes is a plain Uint8Array<ArrayBuffer>: copy so the type matches.
    return new Uint8Array(out);
  }

  private openToken(blob: Uint8Array | Buffer): string {
    const buf = Buffer.from(blob);
    const d = createDecipheriv(
      'aes-256-gcm',
      this.cryptoKey,
      buf.subarray(0, 12),
    );
    d.setAAD(Buffer.from('MyDataSettings:accessToken'));
    // Layout from sealToken: iv(12) | ciphertext | tag(16, last).
    const tag = buf.subarray(buf.length - 16);
    const body = buf.subarray(12, buf.length - 16);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString('utf8');
  }

  /** Masked hint for the UI: last 4 characters (short tokens: last 2), never the secret. */
  static tokenHint(token: string): string {
    const t = token.trim();
    if (t.length < 7) return `...${t.slice(-2)}`;
    return `...${t.slice(-4)}`;
  }

  /**
   * Deterministic UUID (v5-shaped) for the x-operation-id idempotency key.
   *
   * The operation id must (a) be stable per receipt so a retry after a lost
   * response returns the stored result instead of signing a second document,
   * and (b) be accepted by the fiskaltrust middleware. Free-form strings like
   * `ft-<cuid2>` fail requirement (b): the sandbox answers POST /v2/sign with
   * HTTP 500 "An error occurred while processing your request" before any
   * validation (observed 2026-12-09, receipts 20261209-0001..0008) while the
   * same body with a real UUID returns 201. Hash the receipt id into the UUID
   * namespace to satisfy both — same input always yields the same UUID.
   */
  static operationIdFor(receiptId: string): string {
    const hash = createHash('sha1')
      .update('estiasipos-mydata-operation')
      .update(receiptId)
      .digest('hex');
    return [
      hash.slice(0, 8),
      hash.slice(8, 12),
      `5${hash.slice(13, 16)}`, // version 5 nibble
      `${((parseInt(hash.slice(16, 17), 16) & 0x3) | 0x8).toString(16)}${hash.slice(17, 20)}`, // RFC 4122 variant
      hash.slice(20, 32),
    ].join('-');
  }

  /**
   * The per-branch MyDataSettings row, or null when the branch has none (then
   * everything falls back to the env config, exactly as before).
   */
  private async settingsRow(branchId?: string) {
    if (!branchId) return null;
    return this.prisma.myDataSettings.findUnique({ where: { branchId } });
  }

  /**
   * Branch-scoped async config resolution. DB values win; env (MYDATA_*) is
   * the fallback, preserving today's behavior whenever no DB values exist.
   *
   * These are async because the DB row is per-branch while the legacy getters
   * above are env-only. The fiscal record/submission paths call these once per
   * operation instead of the sync getters.
   */
  private async resolveConfig(branchId?: string) {
    const s = await this.settingsRow(branchId);

    const providerUrl = (() => {
      if (s?.providerUrl) {
        try {
          return this.normalizeProviderUrl(
            this.validateProviderUrl(s.providerUrl),
          );
        } catch (err) {
          // Rows written before the allowlist existed (or by a hand-edited
          // DB) must not receive the token. Fall back to the operator's env
          // URL instead of failing the checkout transaction.
          this.logger.error(
            `myDATA: stored provider URL rejected${branchId ? ` (branch ${branchId})` : ''}: ${String(err)}`,
          );
        }
      }
      const url =
        this.config.get<string>('MYDATA_PROVIDER_URL') ??
        'https://pos-api-sandbox.fiskaltrust.cloud';
      return this.normalizeProviderUrl(url);
    })();

    const cashboxId = (() => {
      if (s?.cashboxId?.trim()) return s.cashboxId.trim();
      const explicit = this.config.get<string>('MYDATA_CASHBOX_ID');
      if (explicit) return explicit.trim();
      const envUrl = this.config.get<string>('MYDATA_PROVIDER_URL');
      const fromUrl = envUrl?.match(/\/v2\/([0-9a-fA-F-]{32,36})\/?$/)?.[1];
      return fromUrl ?? this.config.get<string>('MYDATA_VAT_NUMBER') ?? '';
    })();

    let accessToken: string | undefined;
    if (s?.accessTokenEncrypted) {
      try {
        accessToken = this.openToken(s.accessTokenEncrypted);
      } catch (err) {
        // A wrong/unavailable key must not crash the receipt path: log loudly,
        // fall through to env. Without a token the request is rejected anyway.
        this.logger.error(
          `myDATA: could not decrypt stored access token${branchId ? ` (branch ${branchId})` : ''}: ${String(err)}`,
        );
      }
    }
    if (!accessToken) accessToken = this.config.get<string>('MYDATA_API_KEY');

    const queueId = s?.queueId?.trim()
      ? s.queueId.trim()
      : this.config.get<string>('MYDATA_QUEUE_ID')?.trim() || undefined;

    const vatNumber = s?.vatNumber?.trim()
      ? s.vatNumber.trim()
      : this.config.get<string>('MYDATA_VAT_NUMBER')?.trim() || '';

    return { s, providerUrl, cashboxId, accessToken, queueId, vatNumber };
  }

  /** Hosts a stored provider URL may point at. Env-extensible for self-hosted middleware. */
  private allowedProviderHosts(): string[] {
    const extra = (
      this.config.get<string>('MYDATA_ALLOWED_PROVIDER_HOSTS') ?? ''
    )
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    return [
      'pos-api.fiskaltrust.cloud',
      'pos-api-sandbox.fiskaltrust.cloud',
      ...extra,
    ];
  }

  /**
   * A stored provider URL decides where the CashBox access token is sent.
   * Without a host allowlist any `settings.manage` holder could point the
   * branch at their own host and exfiltrate the token through "Test
   * connection" — the https:// check alone does not stop that.
   */
  private validateProviderUrl(raw: string): string {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      throw new BadRequestException('The provider URL is not a valid URL.');
    }
    if (u.protocol !== 'https:') {
      throw new BadRequestException(
        'The provider URL must be an https:// URL (e.g. https://pos-api.fiskaltrust.cloud).',
      );
    }
    if (u.username || u.password) {
      throw new BadRequestException(
        'The provider URL must not contain credentials.',
      );
    }
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const allowed = this.allowedProviderHosts().some((a) =>
      a.startsWith('*.') ? host.endsWith(a.slice(1)) : host === a,
    );
    if (!allowed) {
      throw new BadRequestException(
        `The provider host "${host}" is not allowed. Allowed: ${this.allowedProviderHosts().join(', ')}. ` +
          'Add a host to MYDATA_ALLOWED_PROVIDER_HOSTS for self-hosted middleware.',
      );
    }
    return raw;
  }

  /** Shared URL cleanup (moved from the legacy getter, no behavior change). */
  private normalizeProviderUrl(url: string): string {
    // PosSystem API v2 is addressed by base host + x-cashbox-id header.
    // Older installer configs embedded the cashbox ID in the path
    // (/v2/<cashboxId>) — strip it so endpoints resolve to /v2/sign etc.
    // Only a trailing slash is trimmed (the scheme's "https://" must stay
    // intact; WHATWG tolerates https:/host, but the clean form is expected).
    return url.replace(/\/+$/, '').replace(/\/v2\/[0-9a-fA-F-]{32,36}$/, '');
  }

  private envProviderUrl(): string {
    const url =
      this.config.get<string>('MYDATA_PROVIDER_URL') ??
      'https://pos-api-sandbox.fiskaltrust.cloud';
    return this.normalizeProviderUrl(url);
  }

  // ─── Legacy env config (no branch context) ─────────────────────────────────

  /**
   * Env-only resolved config, preserving the exact pre-DB behavior:
   *   providerUrl: MYDATA_PROVIDER_URL (or sandbox default), cashboxId:
   *   MYDATA_CASHBOX_ID → GUID embedded in the provider URL → VAT number,
   *   apiKey: MYDATA_API_KEY (getOrThrow semantics for the sync callers).
   */
  /** Env-only gate: MYDATA_ENABLED flag (the legacy sync behavior). */
  private envDisabled(): boolean {
    return this.config.get<string>('MYDATA_ENABLED') !== 'true';
  }

  private envConfig(): ResolvedMyDataConfig {
    const providerUrl = this.envProviderUrl();
    const explicit = this.config.get<string>('MYDATA_CASHBOX_ID');
    const fromUrl = this.config
      .get<string>('MYDATA_PROVIDER_URL')
      ?.match(/\/v2\/([0-9a-fA-F-]{32,36})\/?$/)?.[1];
    return {
      s: null,
      providerUrl,
      cashboxId:
        explicit?.trim() ||
        fromUrl ||
        '' ||
        this.config.getOrThrow<string>('MYDATA_VAT_NUMBER'),
      accessToken: this.config.getOrThrow<string>('MYDATA_API_KEY'),
      queueId: this.config.get<string>('MYDATA_QUEUE_ID')?.trim() || undefined,
      vatNumber: this.config.get<string>('MYDATA_VAT_NUMBER') ?? '',
    };
  }

  get isSandbox(): boolean {
    // Env-only view (GET /v1/mydata/health). Fiscal paths use the per-branch
    // resolved config (resolveConfig) instead, so a DB-stored provider URL wins.
    // Same normalisation as the fiscal paths: 'sandbox' in the host, any case.
    return MyDataService.isSandboxUrl(this.envProviderUrl());
  }

  get isEnabled(): boolean {
    // Env-only view (GET /v1/mydata/health). Fiscal paths use the per-branch
    // resolved config instead, so DB-stored credentials win whenever present.
    return (
      this.config.get<string>('MYDATA_ENABLED') === 'true' &&
      !!this.config.get<string>('MYDATA_API_KEY')
    );
  }

  /**
   * Per-branch enablement from the resolved config: a DB row wins (enabled
   * flag + a decryptable stored token); without a row the env logic applies
   * (MYDATA_ENABLED=true plus MYDATA_API_KEY).
   */
  private isEnabledFor(cfg: {
    s: { enabled: boolean; accessTokenEncrypted: Uint8Array | null } | null;
    accessToken?: string;
  }): boolean {
    if (cfg.s) {
      return cfg.s.enabled && !!cfg.accessToken;
    }
    return (
      this.config.get<string>('MYDATA_ENABLED') === 'true' &&
      !!this.config.get<string>('MYDATA_API_KEY')
    );
  }

  private isSandboxFor(cfg: { providerUrl: string }): boolean {
    return MyDataService.isSandboxUrl(cfg.providerUrl);
  }

  /**
   * One definition for "this URL is the sandbox", used both when a receipt is
   * stamped and when the submission run picks its batch. Comparing the raw
   * string with `includes('sandbox')` breaks as soon as the URL is written
   * differently (case, trailing path, host alias), and then a stamped flag and
   * the filter disagree — the receipt stays PENDING forever because the batch
   * it matches is never selected. Normalising host and scheme keeps the two
   * sides in step.
   */
  private static isSandboxUrl(providerUrl: string): boolean {
    try {
      const u = new URL(providerUrl.trim());
      return u.hostname.toLowerCase().includes('sandbox');
    } catch {
      return providerUrl.toLowerCase().includes('sandbox');
    }
  }

  /**
   * The sandbox flag a stored receipt was written with: the receipt's own
   * column, never a fresh look at today's provider URL. A receipt is submitted
   * to the environment it was created for, so the flag belongs to the row.
   */
  private sandboxOf(receipt: { sandbox: boolean }): boolean {
    return receipt.sandbox;
  }

  // ─── Web-UI settings (GET/PUT /v1/mydata/settings, POST /v1/mydata/test) ──

  async getSettings(restaurantId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Branch not found');
    const s = await this.settingsRow(branchId);
    const cfg = await this.resolveConfig(branchId);
    return {
      enabled: s?.enabled ?? false,
      cashboxId: s?.cashboxId ?? null,
      hasToken: !!s?.accessTokenEncrypted,
      tokenHint: s?.accessTokenHint ?? null,
      providerUrl: s?.providerUrl ?? null,
      effectiveProviderUrl: cfg.providerUrl,
      queueId: s?.queueId ?? null,
      vatNumber: s?.vatNumber ?? null,
      sandbox: this.isSandboxFor(cfg),
    } satisfies MyDataSettingsView;
  }

  async saveSettings(
    restaurantId: string,
    userId: string,
    branchId: string,
    dto: MyDataSettingsUpdate,
  ) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Branch not found');

    const cashboxId = dto.cashboxId.trim();
    if (!cashboxId || cashboxId.length > 100) {
      throw new BadRequestException(
        'Enter the fiskaltrust CashBox ID (the queue/cashbox GUID from the fiskaltrust portal).',
      );
    }
    const token = dto.accessToken.trim();
    if (!token) {
      throw new BadRequestException('Enter the CashBox access token.');
    }
    const providerUrl = dto.providerUrl?.trim()
      ? this.validateProviderUrl(dto.providerUrl.trim())
      : null;
    const vatNumber = dto.vatNumber?.trim() || null;
    const queueId = dto.queueId?.trim() || null;

    const row = await this.prisma.myDataSettings.upsert({
      where: { branchId },
      create: {
        branchId,
        enabled: dto.enabled,
        cashboxId,
        accessTokenEncrypted: this.sealToken(token),
        accessTokenHint: MyDataService.tokenHint(token),
        providerUrl,
        queueId,
        vatNumber,
      },
      update: {
        enabled: dto.enabled,
        cashboxId,
        // A new token replaces the stored one; the plaintext never round-trips.
        accessTokenEncrypted: this.sealToken(token),
        accessTokenHint: MyDataService.tokenHint(token),
        providerUrl,
        queueId,
        vatNumber,
      },
    });

    await this.audit.record({
      userId,
      action: 'mydata.settings_changed',
      entity: 'Branch',
      entityId: branchId,
      metadata: {
        enabled: row.enabled,
        cashboxId: row.cashboxId,
        tokenReplaced: true,
        providerUrl: row.providerUrl,
        queueId: row.queueId,
        vatNumber: row.vatNumber,
      },
    });
    return this.getSettings(restaurantId, branchId);
  }

  /**
   * Connectivity test behind the Web-UI "Test connection" button: the same
   * echo/health probe the module has always used, run with exactly the
   * credentials the branch would submit receipts with (DB row first, env
   * fallback). Sends NO receipt — an echo carries no fiscal payload.
   */
  async testConnection(
    restaurantId: string,
    branchId: string,
  ): Promise<{
    reachable: boolean;
    sandbox: boolean;
    usingDbSettings: boolean;
    error?: string;
  }> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Branch not found');
    const cfg = await this.resolveConfig(branchId);
    try {
      const res = await fetch(`${cfg.providerUrl}/v2/echo`, {
        method: 'POST',
        headers: this.authHeadersFor(cfg, randomUUID()),
        body: '{}',
        signal: AbortSignal.timeout(5_000),
      });
      // Same contract as health(): any non-5xx response proves the endpoint is
      // live; 401/404 means credentials are wrong but the host is reachable.
      return {
        reachable: res.status !== 0 && res.status < 500,
        sandbox: this.isSandboxFor(cfg),
        usingDbSettings: !!cfg.s,
        error:
          res.status !== 0 && res.status < 500
            ? undefined
            : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        reachable: false,
        sandbox: this.isSandboxFor(cfg),
        usingDbSettings: !!cfg.s,
        error: String(err),
      };
    }
  }

  // ─── Health Check ──────────────────────────────────────────────────────────

  /**
   * Prüft, ob die CloudCashbox SaaS erreichbar ist (env config, no branch).
   */
  async health(): Promise<boolean> {
    return this.echoProbe(this.envConfig());
  }

  /** Echo probe with an arbitrary resolved config (shared by health/test). */
  private async echoProbe(cfg: ResolvedMyDataConfig): Promise<boolean> {
    try {
      const res = await fetch(`${cfg.providerUrl}/v2/echo`, {
        method: 'POST',
        headers: this.authHeadersFor(cfg, randomUUID()),
        body: '{}',
        signal: AbortSignal.timeout(5_000),
      });
      // 401/404-style responses still prove the endpoint is live; only
      // transport errors below mean unreachable.
      return res.status !== 0 && res.status < 500;
    } catch {
      // Fallback: GET auf die Basis-URL
      try {
        await fetch(`${cfg.providerUrl}`, {
          method: 'GET',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(5_000),
        });
        return true;
      } catch {
        return false;
      }
    }
  }

  /**
   * Reads the response body as text, with a fallback to json() when the
   * runtime stub only implements that (jest mocks). Full-text reading is
   * required for precision-safe uint64 handling.
   */
  private async readRawBody(res: Response): Promise<string> {
    if (typeof res.text === 'function') return res.text();
    return JSON.stringify(await res.json());
  }

  private authHeadersFor(
    cfg: ResolvedMyDataConfig,
    operationId: string,
  ): Record<string, string> {
    // PosSystem API v2 authentication (docs.fiskaltrust.cloud → POS System API
    // → Authentication): every request carries cashbox id + access token plus
    // a per-operation idempotency key. No Bearer Authorization header.
    return {
      'x-cashbox-id': cfg.cashboxId,
      'x-cashbox-accesstoken': cfg.accessToken || '',
      'x-operation-id': operationId,
      'Content-Type': 'application/json',
    };
  }

  // ─── Checkout Integration ───────────────────────────────────────────────────

  /**
   * Wird in derselben Prisma-Transaktion wie der Checkout aufgerufen
   * (orders.service.ts, parallel zu verifactu.recordPaidOrder).
   *
   * Atomic guarantee: eine bezahlte Bestellung ohne fiskalen Record darf es nicht geben.
   */
  async recordPaidOrder(tx: Tx, orderId: string): Promise<void> {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        items: { include: { menuItem: true } },
        payments: true,
        table: true,
      },
    });
    const cfg = await this.resolveConfig(order.branchId);
    if (!this.isEnabledFor(cfg)) return;

    // Idempotent: the same order must not get a second fiscal record. A retried
    // checkout or a replayed request can reach here again; a cancel is the only
    // thing that legitimately adds a second row (status CANCELLED), so those are
    // excluded from the duplicate check rather than skipping the whole order.
    const existing = await tx.myDataReceipt.findFirst({
      where: { orderId, status: { not: 'CANCELLED' } },
      select: { id: true },
    });
    if (existing) return;

    // Charge Items aus Bestellpositionen — each item carries its own
    // taxRateSnapshot (Decimal), so VAT is derived per-line, not per-order.
    // This matches how verifactu.service.ts handles it (Number(i.taxRateSnapshot)).
    // Charge items, each followed by its own discount line.
    //
    // GR doc (Data Structures → Discounts and extras): a charge item carrying
    // the Discount flag is assigned to the charge item *before* it and
    // transmitted as that line's deductionsAmount. "Send every discount
    // directly after the position it belongs to." Appending all discounts at
    // the end of the list instead attributes them to the last position, which
    // is both wrong and can exceed that line's net value (myDATA error 241).
    const discountTotal =
      Number(order.discountAmount ?? 0) +
      Number(order.loyaltyDiscountAmount ?? 0);
    const grossSum = order.items.reduce(
      (sum, it) => sum + Number(it.lineTotal),
      0,
    );

    // Split the discount across the lines in proportion to their value, then
    // push the rounding remainder onto the largest line so the parts add up to
    // exactly the discount that was granted.
    const discountShares: number[] = order.items.map(() => 0);
    if (discountTotal > 0 && grossSum > 0) {
      let allocated = 0;
      order.items.forEach((item, idx) => {
        const share =
          Math.round(
            ((discountTotal * Number(item.lineTotal)) / grossSum) * 100,
          ) / 100;
        // A discount may not exceed the line's own net value (myDATA 241).
        discountShares[idx] = Math.min(share, Number(item.lineTotal));
        allocated += discountShares[idx];
      });
      const drift = Math.round((discountTotal - allocated) * 100) / 100;
      if (drift !== 0) {
        let maxIdx = 0;
        order.items.forEach((item, idx) => {
          if (Number(item.lineTotal) > Number(order.items[maxIdx].lineTotal))
            maxIdx = idx;
        });
        discountShares[maxIdx] = Math.min(
          Math.round((discountShares[maxIdx] + drift) * 100) / 100,
          Number(order.items[maxIdx].lineTotal),
        );
      }
    }

    const chargeItems: FtChargeItem[] = [];
    let position = 0;
    order.items.forEach((item, idx) => {
      const vatRate = Number(item.taxRateSnapshot);
      const desc = (item.nameSnapshot ?? `Item ${idx + 1}`).slice(0, 200);
      if (!GREEK_VAT_RATES.has(vatRate)) {
        // Wrong article master data cannot be fiscalised: fiskaltrust rejects
        // the receipt with "VATRate ... is invalid for the given Type of VAT"
        // only after a full round-trip, which hides the real cause behind
        // retries. Name the article and the valid rates right here.
        this.logger.error(
          `Order ${order.orderNumber}: article "${desc}" carries VAT rate ${vatRate}%, ` +
            `which does not exist in Greece (valid: ${[...GREEK_VAT_RATES].sort((a, b) => a - b).join(', ')}%). ` +
            'Fix the article master data — myDATA will reject this receipt.',
        );
      }
      const itemCase = this.chargeItemCase(vatRate);

      position += 1;
      chargeItems.push({
        Quantity: Number(item.quantity ?? 1),
        Description: desc,
        Amount: Number(item.lineTotal),
        VATRate: vatRate,
        Position: position,
        ftChargeItemCase: itemCase,
      });

      // The discount for this line goes immediately after it, on the same VAT
      // rate, as a negative amount.
      const share = discountShares[idx];
      if (share > 0 && itemCase !== undefined) {
        position += 1;
        chargeItems.push({
          Quantity: 1,
          Description: 'Discount',
          Amount: -share,
          VATRate: vatRate,
          Position: position,
          ftChargeItemCase: itemCase | DISCOUNT_FLAG,
        });
      }
    });

    // Tip and delivery fee are part of what the guest paid (totalDue feeds
    // the pay items) but sit on no order item line. v2 requires
    // sum(chargeItems) == sum(payItems): without these lines a tipped or
    // delivered sale ships unbalanced, the middleware rejects it on every
    // retry and it decays to FAILED. Tip: Type of Service S=3, Not Taxable
    // (V=8). Delivery: supply of goods (S=1) at the standard Greek 24% rate.
    if (Number(order.tipAmount) > 0) {
      position += 1;
      chargeItems.push({
        Quantity: 1,
        Description: 'Tip',
        Amount: Number(order.tipAmount),
        VATRate: 0,
        Position: position,
        ftChargeItemCase: CHARGE_ITEM_CASE_TIP,
      });
    }
    if (Number(order.deliveryFee) > 0) {
      position += 1;
      chargeItems.push({
        Quantity: 1,
        Description: 'Delivery',
        Amount: Number(order.deliveryFee),
        VATRate: 24,
        Position: position,
        ftChargeItemCase: this.chargeItemCase(24)!,
      });
    }

    // Pay Items aus Zahlungen — PaymentMethod is an uppercase enum (CASH, CARD, ...)
    //
    // The payment type byte must match the tender, or myDATA files the receipt
    // under the wrong payment type. IRIS (account-to-account instant payment,
    // mandatory for B2C in Greece since 1.12.2025) is its own type 8 and
    // travels as PP=0A with Description "IRIS" — the description is what
    // selects the IRIS sub-type, so it must not be the raw enum name.
    const payItems: FtPayItem[] = order.payments.map((pay, idx) => {
      const method = String(pay.method);
      const isIris = pay.method === 'IRIS';
      // Terminal data captured at checkout (provider signature + AADE
      // transaction id) rides on exactly the pay item it belongs to, in the
      // generic aadeSignatureData shape the Middleware reads case-insensitively.
      const terminal = parseAadeSignatureData(pay.aadeSignatureData);
      return {
        Description: isIris ? 'IRIS' : method,
        Amount: Number(pay.amount),
        Position: idx + 1,
        ftPayItemCase: this.payItemCase(pay.method),
        ...(terminal ? { ftPayItemCaseData: terminal } : {}),
      };
    });

    // Per-VAT-rate totals, kept for local reporting. v2 requests carry a single
    // gross cbReceiptAmount instead of this v0-style array.
    const vatBuckets = new Map<number, number>();
    for (const ci of chargeItems) {
      vatBuckets.set(ci.VATRate, (vatBuckets.get(ci.VATRate) ?? 0) + ci.Amount);
    }

    // Discounts were already emitted directly after their position above — see
    // the GR rule that a flagged charge item is assigned to the line before it.
    const amounts: FtAmount[] = [...vatBuckets.entries()].map(
      ([rate, amt]) => ({
        ftAmount: amt,
        ftTaxCR: rate,
      }),
    );

    await tx.myDataReceipt.create({
      data: {
        orderId,
        orderNumber: order.orderNumber,
        branchId: order.branchId,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: JSON.stringify(amounts),
        chargeItems: JSON.stringify(
          chargeItems.map((ci) => ({
            ...ci,
            ftChargeItemCase: ci.ftChargeItemCase?.toString(),
          })),
        ),
        payItems: JSON.stringify(
          payItems.map((pi) => ({
            ...pi,
            ftPayItemCase: pi.ftPayItemCase?.toString(),
          })),
        ),
        tableArea: order.table?.number ?? null,
        totalAmount: Number(order.totalAmount),
        cbReceiptMoment: order.updatedAt ?? new Date(),
        status: 'PENDING',
        sandbox: this.isSandboxFor(cfg),
        documentType: 'SALE',
      },
    });

    this.logger.debug(
      `MyDataReceipt created for order ${order.orderNumber} (pending submission)`,
    );
  }

  /**
   * Fiscal record for a refund of an already paid sale.
   *
   * myDATA never edits a document, so a refund is a receipt of its own, flagged
   * IsReturn/IsRefund and referencing the sale it reverses. Writing it in the
   * same transaction as the money movement gives the same guarantee as the sale:
   * money may not leave without a fiscal record.
   *
   * Full refund (everything comes back): the receipt-level flag marks it and
   * every original line is inverted. Partial refund: only the lines that came
   * back carry the item flag — that is what separates it from a full refund.
   * Source: general/cash-register-integration/refunds-and-voids, Table 3.
   */
  async recordRefund(
    tx: Tx,
    orderId: string,
    refundId: string,
    refundAmount: number,
    method: string,
    returnedItems?: { orderItemId: string; quantity: number }[],
  ): Promise<void> {
    const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

    // Idempotent: refundId is unique on the receipt, so a replayed refund can
    // never fiscalise twice.
    const existing = await tx.myDataReceipt.findFirst({
      where: { refundId },
      select: { id: true },
    });
    if (existing) return;

    // Without a sale record there is nothing to correct — myDATA was off when
    // the sale happened, and a refund document would reference a document the
    // authority never saw.
    const sale = await tx.myDataReceipt.findFirst({
      where: {
        orderId,
        documentType: 'SALE',
        status: { in: ['SUBMITTED', 'PENDING'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!sale) {
      // Fail-visible, not silent (BSI-BUGHUNT-2026-12-17 F1): money is about
      // to leave without a fiscal record. When the integration is off for
      // this branch that is expected (nothing to correct). When it is ON,
      // write a FAILED refund row so the gap shows in stats/exports and an
      // operator can re-fiscalise, instead of only a log line.
      const stub = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { branchId: true, orderNumber: true },
      });
      const cfgNoSale = await this.resolveConfig(stub.branchId);
      if (!this.isEnabledFor(cfgNoSale)) return;
      await tx.myDataReceipt.create({
        data: {
          orderId,
          orderNumber: `${stub.orderNumber}-R${refundId.slice(-6).toUpperCase()}`,
          branchId: stub.branchId,
          documentType: 'REFUND',
          refundId,
          amounts: '[]',
          chargeItems: '[]',
          payItems: '[]',
          totalAmount: refundAmount,
          status: 'FAILED',
          providerFooter:
            'no SUBMITTED/PENDING sale receipt — refund not fiscalised',
        },
      });
      this.logger.error(
        `Refund ${refundId}: no myDATA sale receipt for order ${orderId} — FAILED refund row written, operator must revisit`,
      );
      return;
    }

    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { items: true },
    });
    const cfg = await this.resolveConfig(order.branchId);
    if (!this.isEnabledFor(cfg)) return;

    const saleTotal = Number(order.totalAmount);
    const isFullRefund = refundAmount >= saleTotal - 0.005;
    const grossSum = order.items.reduce((s, i) => s + Number(i.lineTotal), 0);
    // The sale receipt charged lineTotal plus a separate negative Discount
    // line per item (same proportional split as recordPaidOrder), so the
    // refund must invert that exact structure: items gross, discounts
    // negative, tip/delivery as their own lines. Without these shares a
    // refunded discounted bill reverses amounts myDATA never netted.
    const discountTotal =
      Number(order.discountAmount ?? 0) +
      Number(order.loyaltyDiscountAmount ?? 0);
    const discountShares: number[] = order.items.map(() => 0);
    if (discountTotal > 0 && grossSum > 0) {
      let allocated = 0;
      order.items.forEach((item, idx) => {
        const s =
          Math.round(
            ((discountTotal * Number(item.lineTotal)) / grossSum) * 100,
          ) / 100;
        discountShares[idx] = Math.min(s, Number(item.lineTotal));
        allocated += discountShares[idx];
      });
      const drift = Math.round((discountTotal - allocated) * 100) / 100;
      if (drift !== 0) {
        let maxIdx = 0;
        order.items.forEach((item, idx) => {
          if (Number(item.lineTotal) > Number(order.items[maxIdx].lineTotal))
            maxIdx = idx;
        });
        discountShares[maxIdx] = Math.min(
          Math.round((discountShares[maxIdx] + drift) * 100) / 100,
          Number(order.items[maxIdx].lineTotal),
        );
      }
    }
    // Money-only refunds scale the sale's structure by the refunded share of
    // the net total (gross minus discount): items and discounts shrink
    // together, so the charge sum equals the money actually paid back.
    const netTotal = grossSum - discountTotal;

    const returnedByItem = new Map<string, number>();
    for (const ret of returnedItems ?? []) {
      returnedByItem.set(
        ret.orderItemId,
        (returnedByItem.get(ret.orderItemId) ?? 0) + ret.quantity,
      );
    }

    const chargeItems: FtChargeItem[] = [];
    let position = 0;

    for (const item of order.items) {
      const vatRate = Number(item.taxRateSnapshot);
      const itemCase = this.chargeItemCase(vatRate);
      // A line on an unknown Greek rate cannot be fiscalised; the sale already
      // logged that as bad master data, so skip it instead of inventing a case.
      if (itemCase === undefined) continue;

      let quantity: number;
      let amount: number;

      if (isFullRefund) {
        quantity = Number(item.quantity ?? 1);
        amount = -Math.abs(Number(item.lineTotal));
      } else if (returnedByItem.size > 0) {
        // Only the units the staff member said came back.
        const qtyBack = returnedByItem.get(item.id) ?? 0;
        if (qtyBack <= 0) continue;
        // Mirror the sale's structure: items carry the gross lineTotal and
        // the mirrored Discount lines further down subtract the returned
        // units' share of the order discount. Netting the unit price here as
        // well would subtract the discount twice.
        const unitPrice =
          Number(item.lineTotal) / Math.max(1, Number(item.quantity ?? 1));
        quantity = qtyBack;
        amount = -(unitPrice * qtyBack);
      } else {
        // Money-only partial refund: scale the sale's own structure by
        // k = refundAmount / netTotal (gross minus discount); items and
        // discounts shrink together, so charge sum == money paid back.
        const k = netTotal > 0 ? refundAmount / netTotal : 0;
        const lineAmount = r2(k * Number(item.lineTotal));
        if (lineAmount <= 0) continue;
        quantity = Number(item.quantity ?? 1);
        amount = -lineAmount;
      }

      position += 1;
      chargeItems.push({
        Quantity: quantity,
        Description: (item.nameSnapshot ?? `Item ${position}`).slice(0, 200),
        Amount: r2(amount),
        VATRate: vatRate,
        Position: position,
        ftChargeItemCase: itemCase | ITEM_RETURN_FLAG,
      });
    }

    if (chargeItems.length === 0) {
      // Fail-visible (BSI F1): a buildable-empty charge structure still moves
      // money; leave a FAILED row instead of vanishing.
      await tx.myDataReceipt.create({
        data: {
          orderId,
          orderNumber: `${order.orderNumber}-R${refundId.slice(-6).toUpperCase()}`,
          branchId: order.branchId,
          documentType: 'REFUND',
          refundId,
          amounts: '[]',
          chargeItems: '[]',
          payItems: '[]',
          totalAmount: refundAmount,
          status: 'FAILED',
          providerFooter:
            'no charge lines could be built — refund not fiscalised',
        },
      });
      this.logger.error(
        `Refund ${refundId}: no charge lines could be built — FAILED refund row written for order ${orderId}`,
      );
      return;
    }

    // Mirror the sale's negative Discount lines so the charge sum equals the
    // money actually paid back and every VAT bucket is reversed with the tax
    // it carried. Full refund: every share in full. Per-item return: the
    // returned units' share. Money-only: scaled by the same k as the items.
    if (discountTotal > 0 && grossSum > 0) {
      for (let idx = 0; idx < order.items.length; idx++) {
        const item = order.items[idx];
        const share = discountShares[idx];
        if (share <= 0) continue;
        const vatRate = Number(item.taxRateSnapshot);
        if (this.chargeItemCase(vatRate) === undefined) continue;
        // The mirror carries a POSITIVE amount: Table 4 says IsReturn/IsRefund
        // inverts the Discount flag's sign convention, so on a return receipt
        // the reversed discount is a positive line. Sale: items +124 and
        // discount -24 net to the pay total; refund: items -124 and discount
        // +24 net to -pay. A negative here would double-subtract the discount.
        let inverted: number;
        if (isFullRefund) {
          inverted = r2(share);
        } else if (returnedByItem.size > 0) {
          const qtyBack = returnedByItem.get(item.id) ?? 0;
          if (qtyBack <= 0) continue;
          inverted = r2(
            (share / Math.max(1, Number(item.quantity ?? 1))) * qtyBack,
          );
        } else {
          const k = netTotal > 0 ? refundAmount / netTotal : 0;
          inverted = r2(k * share);
        }
        if (r2(inverted) === 0) continue;
        position += 1;
        chargeItems.push({
          Quantity: 1,
          Description: 'Discount',
          Amount: inverted,
          VATRate: vatRate,
          Position: position,
          ftChargeItemCase:
            this.chargeItemCase(vatRate)! | ITEM_RETURN_FLAG | DISCOUNT_FLAG,
        });
      }
    }

    // A full refund also reverses tip and delivery fee: they were part of
    // the paid total and carried as sale charge items (v2 balance).
    if (isFullRefund) {
      if (Number(order.tipAmount) > 0) {
        position += 1;
        chargeItems.push({
          Quantity: 1,
          Description: 'Tip',
          Amount: -r2(Number(order.tipAmount)),
          VATRate: 0,
          Position: position,
          ftChargeItemCase: CHARGE_ITEM_CASE_TIP | ITEM_RETURN_FLAG,
        });
      }
      if (Number(order.deliveryFee) > 0) {
        position += 1;
        chargeItems.push({
          Quantity: 1,
          Description: 'Delivery',
          Amount: -r2(Number(order.deliveryFee)),
          VATRate: 24,
          Position: position,
          ftChargeItemCase:
            (this.chargeItemCase(24) ?? CHARGE_ITEM_BASE) | ITEM_RETURN_FLAG,
        });
      }
    }

    // v2 requires sum(chargeItems) == sum(payItems); the refunded money is
    // the pay item, flagged as a return because it was already collected
    // once. BSI F2: the pay item carries the money ACTUALLY refunded, not
    // the self-computed charge sum — balancing by construction would hide a
    // divergence between the fiscal doc and the money movement. A material
    // mismatch (>5 cents) marks the row FAILED up front so it cannot
    // silently reach myDATA unbalanced; rounding-level drift stays PENDING.
    const chargeSum = r2(chargeItems.reduce((s, ci) => s + ci.Amount, 0));
    const payAmount = -r2(refundAmount);
    const payMismatch = Math.abs(chargeSum - payAmount) > 0.05;

    // A refund mirrors the ORIGINAL tender, not whatever `method` the caller
    // passes: the sale receipt's stored pay items are the authority for what
    // the money actually was. A multi-tender sale refunds as one reversed
    // pay item per original tender (scaled by the refunded share), a partial
    // one scales them proportionally; each keeps the original case so an
    // IRIS/KARTEN refund stays the right myDATA payment type. Callers whose
    // stored row has no readable pay items (older rows) fall back to the
    // passed method as before.
    const salePayItems = safeParsePayItems(sale.payItems);
    const share = saleTotal > 0 ? refundAmount / saleTotal : 1;
    const payItems: FtPayItem[] =
      salePayItems.length > 0
        ? isFullRefund
          ? salePayItems.map((pi) => ({
              Description: pi.Description,
              Amount: -r2(Math.abs(pi.Amount)),
              Position: pi.Position ?? 1,
              ftPayItemCase:
                (pi.ftPayItemCase !== undefined
                  ? this.repairPayItemCase(pi.ftPayItemCase)
                  : undefined) ?? this.payItemCase(method) | ITEM_RETURN_FLAG,
              ...(pi.ftPayItemCaseData
                ? { ftPayItemCaseData: pi.ftPayItemCaseData }
                : {}),
            }))
          : salePayItems.map((pi) => ({
              Description: pi.Description,
              Amount: -r2(Math.abs(pi.Amount) * share),
              Position: pi.Position ?? 1,
              ftPayItemCase:
                (pi.ftPayItemCase !== undefined
                  ? this.repairPayItemCase(pi.ftPayItemCase)
                  : undefined) ?? this.payItemCase(method) | ITEM_RETURN_FLAG,
              ...(pi.ftPayItemCaseData
                ? { ftPayItemCaseData: pi.ftPayItemCaseData }
                : {}),
            }))
        : [
            {
              Description: method === 'IRIS' ? 'IRIS' : String(method),
              Amount: payAmount,
              Position: 1,
              ftPayItemCase: this.payItemCase(method) | ITEM_RETURN_FLAG,
            },
          ];
    if (payMismatch) {
      this.logger.error(
        `Refund ${refundId}: charge sum ${chargeSum} diverges from refunded money ${payAmount} — receipt written as FAILED`,
      );
    }

    const vatBuckets = new Map<number, number>();
    for (const ci of chargeItems) {
      vatBuckets.set(ci.VATRate, (vatBuckets.get(ci.VATRate) ?? 0) + ci.Amount);
    }
    const amounts: FtAmount[] = [...vatBuckets.entries()].map(
      ([rate, amt]) => ({
        ftAmount: amt,
        ftTaxCR: rate,
      }),
    );

    await tx.myDataReceipt.create({
      data: {
        orderId,
        orderNumber: `${order.orderNumber}-R${refundId.slice(-6).toUpperCase()}`,
        branchId: order.branchId,
        // A full refund carries the receipt-level flag; a partial one leaves it
        // off and relies on the item flags (see Table 3 of the GR docs).
        receiptCase: isFullRefund
          ? RECEIPT_CASE_REFUND
          : RECEIPT_CASE_POS_RECEIPT,
        amounts: JSON.stringify(amounts),
        chargeItems: JSON.stringify(
          chargeItems.map((ci) => ({
            ...ci,
            ftChargeItemCase: ci.ftChargeItemCase?.toString(),
          })),
        ),
        payItems: JSON.stringify(
          payItems.map((pi) => ({
            ...pi,
            ftPayItemCase: pi.ftPayItemCase?.toString(),
          })),
        ),
        tableArea: null,
        // BSI F2: material mismatch → row lands as FAILED, not PENDING.
        // NOTE: payItems already balance the receipt by carrying
        // -refundAmount; submitReceipt tolerates chargeSum != paySum for
        // FAILED rows because they are never POSTed (operator revisits).
        totalAmount: chargeSum,
        cbReceiptMoment: new Date(),
        status: payMismatch ? 'FAILED' : 'PENDING',
        sandbox: this.isSandboxFor(cfg),
        documentType: 'REFUND',
        refundId,
        originalReceiptId: sale.id,
      },
    });

    this.logger.debug(
      `MyDataReceipt created for refund of ${order.orderNumber} ` +
        `(${isFullRefund ? 'full' : 'partial'}, pending submission)`,
    );
  }

  /**
   * Fiscal record for a cash movement without a sale: float top-up, cash to
   * the safe/bank, owner withdrawal, tips taken out.
   *
   * The Middleware journals a payment transfer (ftReceiptCase 0002): one
   * charge item of type A "Cash transfer" (not taxable, V=8, Rate 0) plus one
   * cash pay item with the same signed amount. Positive = into the drawer,
   * negative = out. The charge item creates no turnover; myDATA does not see
   * this as revenue, but the drawer stays traceable.
   *
   * Signed per docs.fiskaltrust.cloud
   * .../cash-register-integration/cash-drawer-movements: charge and pay item
   * carry the same sign so the receipt balances.
   */
  async recordCashMovement(
    tx: Tx,
    branchId: string,
    movementId: string,
    direction: 'IN' | 'OUT',
    amount: number,
    reason: string,
    occurredOn: Date,
  ): Promise<void> {
    const cfg = await this.resolveConfig(branchId);
    if (!this.isEnabledFor(cfg)) return;

    const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

    // Idempotent: movementId is unique on the receipt, so a replayed offline
    // event can never fiscalise twice.
    const existing = await tx.myDataReceipt.findFirst({
      where: { cashMovementId: movementId },
      select: { id: true },
    });
    if (existing) return;

    const signed = direction === 'IN' ? r2(amount) : -r2(amount);
    const chargeItems: FtChargeItem[] = [
      {
        Quantity: 1,
        Description: `Cash movement: ${reason}`.slice(0, 200),
        Amount: signed,
        VATRate: 0,
        Position: 1,
        ftChargeItemCase: CHARGE_ITEM_CASE_CASH_TRANSFER,
      },
    ];
    const payItems: FtPayItem[] = [
      {
        Description: 'Cash',
        Amount: signed,
        Position: 1,
        ftPayItemCase: PAY_CASH,
      },
    ];
    const amounts: FtAmount[] = [{ ftAmount: signed, ftTaxCR: 0 }];

    await tx.myDataReceipt.create({
      data: {
        // No order exists for a movement; the movement id takes the orderId
        // slot so the column stays NOT NULL without a schema change.
        orderId: movementId,
        branchId,
        orderNumber: `CASH-${movementId}`,
        receiptCase: RECEIPT_CASE_PAYMENT_TRANSFER,
        amounts: JSON.stringify(amounts),
        chargeItems: JSON.stringify(
          chargeItems.map((ci) => ({
            ...ci,
            ftChargeItemCase: ci.ftChargeItemCase?.toString(),
          })),
        ),
        payItems: JSON.stringify(
          payItems.map((pi) => ({
            ...pi,
            ftPayItemCase: pi.ftPayItemCase?.toString(),
          })),
        ),
        tableArea: null,
        totalAmount: signed,
        cbReceiptMoment: occurredOn,
        status: 'PENDING',
        sandbox: this.isSandboxFor(cfg),
        documentType: 'CASH_MOVEMENT',
        cashMovementId: movementId,
      },
    });
  }

  // ─── Fiscal closings (DailyOperations) ─────────────────────────────────────

  /**
   * Queues the fiscal daily closing for a business day. Called inside the
   * same transaction that writes the CashClosing, so a closed day without its
   * fiskaltrust closing receipt cannot exist.
   *
   * The receipt carries no charge or pay items: a closing concludes a period,
   * it does not sell anything. Greece books it as a no-op, so there is no MARK
   * to wait for — submitReceipt treats that as success for CLOSING rows.
   */
  async recordDailyClosing(
    tx: Tx,
    branchId: string,
    cashClosingId: string,
    businessDate: string,
  ): Promise<void> {
    const cfg = await this.resolveConfig(branchId);
    if (!this.isEnabledFor(cfg)) return;

    const existing = await tx.myDataReceipt.findFirst({
      where: { cashClosingId },
      select: { id: true },
    });
    if (existing) return;

    await tx.myDataReceipt.create({
      data: {
        // No order exists for a closing; the cash closing id takes the orderId
        // slot so the column stays NOT NULL without a schema change.
        orderId: `CLOSING-${cashClosingId}`,
        branchId,
        // cbReceiptReference is the idempotency key at the provider and must be
        // unique per cashbox. One cashbox can serve several branches, so the
        // branch id is part of the reference — otherwise two branches closing
        // the same day would collide and the second would get the first's
        // stored response instead of its own receipt.
        orderNumber: `CLOSE-${businessDate}-${branchId.slice(-6)}`,
        receiptCase: RECEIPT_CASE_DAILY_CLOSING,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 0,
        // The closing belongs to the business day, not to the moment staff
        // happened to press the button.
        cbReceiptMoment: new Date(`${businessDate}T23:59:59.000Z`),
        status: 'PENDING',
        sandbox: this.isSandboxFor(cfg),
        documentType: 'CLOSING',
        cashClosingId,
        closingDate: new Date(`${businessDate}T00:00:00.000Z`),
      },
    });
  }

  /**
   * Backstop for a missed cash close: fiskaltrust wants a daily closing for
   * every queue, even when nobody counted the till. Runs every 15 minutes and
   * closes the previous local business day once it has any fiscal activity and
   * is old enough (03:00 local) to be over. Off unless
   * MYDATA_AUTO_DAILY_CLOSING=true.
   */
  @Cron('*/15 * * * *')
  async sendDueDailyClosings(): Promise<void> {
    if (this.closing) return;
    // The auto-closing backstop stays an env feature (server operator):
    // per-branch DB enablement gates the fiscal paths, not this cron.
    if (this.config.get<string>('MYDATA_ENABLED') !== 'true') return;
    if (this.config.get<string>('MYDATA_AUTO_DAILY_CLOSING') !== 'true') return;
    this.closing = true;
    try {
      const branches = await this.prisma.branch.findMany({
        where: { isActive: true },
        select: {
          id: true,
          restaurant: { select: { timezone: true } },
        },
      });
      for (const branch of branches) {
        const tz = branch.restaurant?.timezone ?? 'Europe/Athens';
        const now = new Date();
        const localToday = localDate(now, tz);
        const { minute } = localMinuteAndDay(now, tz);
        // Before 03:00 local the business day is still running (late dinners,
        // cleanup); closing it then would split the evening across two days.
        if (minute < 3 * 60) continue;

        const day = addDaysToDate(localToday, -1);
        const dayStart = new Date(`${day}T00:00:00.000Z`);
        const already = await this.prisma.myDataReceipt.findFirst({
          where: {
            branchId: branch.id,
            documentType: 'CLOSING',
            closingDate: dayStart,
          },
          select: { id: true },
        });
        if (already) continue;

        // Nothing happened, nothing to close. Avoid filling the queue with
        // empty closings for branches that were shut that day.
        const activity = await this.prisma.myDataReceipt.count({
          where: {
            branchId: branch.id,
            documentType: { in: ['SALE', 'REFUND', 'CASH_MOVEMENT'] },
            cbReceiptMoment: {
              gte: dayStart,
              lt: new Date(dayStart.getTime() + 86_400_000),
            },
          },
        });
        if (activity === 0) continue;

        // Stamp the environment from the branch-resolved config, the same way
        // every other fiscal path does (sendPending filters with it). The env
        // view here mismatches any DB-stored provider URL and would leave the
        // obligatory closing PENDING forever.
        const cfg = await this.resolveConfig(branch.id);

        await this.prisma.myDataReceipt.create({
          data: {
            orderId: `CLOSING-AUTO-${branch.id}-${day}`,
            branchId: branch.id,
            orderNumber: `CLOSE-${day}-${branch.id.slice(-6)}`,
            receiptCase: RECEIPT_CASE_DAILY_CLOSING,
            amounts: '[]',
            chargeItems: '[]',
            payItems: '[]',
            tableArea: null,
            totalAmount: 0,
            cbReceiptMoment: new Date(`${day}T23:59:59.000Z`),
            status: 'PENDING',
            sandbox: this.isSandboxFor(cfg),
            documentType: 'CLOSING',
            closingDate: dayStart,
          },
        });
        this.logger.log(
          `Queued automatic daily closing for branch ${branch.id}, ${day}`,
        );
      }
    } finally {
      this.closing = false;
    }
  }

  /**
   * Queues the fiscal monthly closing. fiskaltrust requires the daily closing
   * for every day of the period before the monthly one; closeMonth() in the
   * accounting service enforces that order and calls this in the same
   * transaction as the MonthlyClosing lock row.
   *
   * closingDate carries the FIRST day of the month. The composite unique key
   * (branch, day, documentType) is discriminated by documentType, so the
   * MONTHLY_CLOSING row never collides with the day-1 DAILY closing that used
   * to make it permanently unissuable for any month with activity on its
   * first day.
   */
  async recordMonthlyClosing(
    tx: Tx,
    branchId: string,
    month: string,
  ): Promise<void> {
    const cfg = await this.resolveConfig(branchId);
    if (!this.isEnabledFor(cfg)) return;

    // Day 1 stays the closing date; the document type now discriminates
    // against the day-1 DAILY closing that shares it under the composite key.
    const [y, m] = month.split('-').map(Number);
    const monthEnd = new Date(Date.UTC(y, m, 0, 23, 59, 59, 0)); // receipt moment
    const monthStart = new Date(`${month}-01T00:00:00.000Z`);
    const existing = await tx.myDataReceipt.findFirst({
      where: {
        branchId,
        documentType: 'MONTHLY_CLOSING',
        closingDate: monthStart,
        receiptCase: RECEIPT_CASE_MONTHLY_CLOSING,
      },
      select: { id: true },
    });
    if (existing) return;

    // cashClosingId stays null: no day-close belongs to a month. The composite
    // unique key (branchId, closingDate, documentType) is the idempotency guard.
    await tx.myDataReceipt.create({
      data: {
        orderId: `CLOSING-M-${branchId}-${month}`,
        branchId,
        orderNumber: `CLOSE-${month}-${branchId.slice(-6)}`,
        receiptCase: RECEIPT_CASE_MONTHLY_CLOSING,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 0,
        cbReceiptMoment: monthEnd,
        status: 'PENDING',
        sandbox: this.isSandboxFor(cfg),
        documentType: 'MONTHLY_CLOSING',
        closingDate: monthStart,
      },
    });
  }

  /**
   * Queues the fiscal yearly closing (fiskaltrust case 2013). Same no-op
   * semantics as the monthly one in Greece — no myDATA document, but the
   * receipt journals into the queue's annual report. closeYear() enforces the
   * day → month → year order and calls this in the same transaction as the
   * YearlyClosing lock row.
   *
   * closingDate carries the FIRST day of the fiscal year window. The
   * composite unique key (branch, day, documentType) is discriminated by
   * documentType, so the YEARLY_CLOSING row never collides with that day's
   * DAILY (or a MONTHLY) closing row.
   */
  async recordYearlyClosing(
    tx: Tx,
    branchId: string,
    year: string,
    fromDate: string,
  ): Promise<void> {
    const cfg = await this.resolveConfig(branchId);
    if (!this.isEnabledFor(cfg)) return;

    // Day 1 of the window stays the closing date; the document type now
    // discriminates against the DAILY/MONTHLY closing rows sharing it.
    const yearStart = new Date(`${fromDate}T00:00:00.000Z`);
    const existing = await tx.myDataReceipt.findFirst({
      where: {
        branchId,
        documentType: 'YEARLY_CLOSING',
        closingDate: yearStart,
        receiptCase: RECEIPT_CASE_YEARLY_CLOSING,
      },
      select: { id: true },
    });
    if (existing) return;

    await tx.myDataReceipt.create({
      data: {
        orderId: `CLOSING-Y-${branchId}-${year}`,
        branchId,
        orderNumber: `CLOSE-${year}-${branchId.slice(-6)}`,
        receiptCase: RECEIPT_CASE_YEARLY_CLOSING,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 0,
        cbReceiptMoment: yearStart,
        status: 'PENDING',
        sandbox: this.isSandboxFor(cfg),
        documentType: 'YEARLY_CLOSING',
        closingDate: yearStart,
      },
    });
  }

  /**
   * Cron-Job: alle 5 Minuten werden pending MyDataReceipts an die
   * CloudCashbox SaaS geschickt.
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async sendPending(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      // Submission runs per branch because credentials are branch-scoped:
      // the sandbox flag and the cashbox/token can differ between branches
      // (DB-stored provider URL), so one global sandbox filter is wrong.
      const branchIds = (
        await this.prisma.myDataReceipt.groupBy({
          by: ['branchId'],
          where: { status: 'PENDING' },
        })
      ).map((g) => g.branchId);

      for (const branchId of branchIds) {
        const cfg = await this.resolveConfig(branchId);
        if (!this.isEnabledFor(cfg)) continue;
        // CRITICAL: only receipts stamped for THIS branch's current environment
        // may be submitted. If the provider URL was switched from sandbox to
        // production, old sandbox PENDING receipts must NOT reach the live myDATA
        // system (real AADE, irrevocable).
        //
        // The test is against the receipt's stored flag, compared with the
        // environment the branch resolves to now. Recomputing the flag from the
        // URL and using it as a filter dropped receipts whenever the two
        // disagreed (see isSandboxUrl); selecting by both keeps the run honest
        // and lets a mismatching receipt be found rather than silently skipped.
        const sandboxNow = this.isSandboxFor(cfg);
        const pending = await this.prisma.myDataReceipt.findMany({
          where: { status: 'PENDING', branchId },
          take: BATCH,
          orderBy: { createdAt: 'asc' },
        });
        for (const receipt of pending) {
          if (this.sandboxOf(receipt) !== sandboxNow) {
            // Left PENDING on purpose: the operator switches the branch back to
            // this mode and the receipt is picked up again. Flagged so it never
            // looks like a live failure.
            this.logger.warn(
              `Receipt ${receipt.orderNumber} is stamped sandbox=${String(
                this.sandboxOf(receipt),
              )} but branch ${branchId} now points at the ${
                sandboxNow ? 'sandbox' : 'production'
              } environment; not submitting it.`,
            );
            continue;
          }
          try {
            await this.submitOne(receipt, cfg);
          } catch (err) {
            await this.recordSubmissionFailure(receipt, err);
          }
        }
      }
    } finally {
      this.sending = false;
    }
  }

  /** Submits one receipt and stores the successful result. */
  private async submitOne(
    receipt: Parameters<MyDataService['submitReceipt']>[0],
    cfg: ResolvedMyDataConfig,
  ): Promise<void> {
    try {
      const result = await this.submitReceipt(receipt, cfg);
      await this.prisma.myDataReceipt.update({
        where: { id: receipt.id },
        data: {
          status: 'SUBMITTED',
          mark: result.mark,
          uid: result.uid,
          authenticationCode: result.authenticationCode,
          uniqueDocumentIdentifier: result.uniqueDocumentIdentifier,
          qrCodeUrl: result.qrCodeUrl,
          ftReceiptIdentification: result.receiptIdentification || null,
          ftQueueItemID: result.queueItemId || null,
          ftQueueRow: result.queueRow,
          ftTimestamp: new Date(result.timestamp),
          // v2 carries no receipt number or hash; keep the columns for old rows.
          ftReceiptNumber: result.receiptNumber || null,
          ftHash: result.hash || null,
          transmissionFailure: result.transmissionFailure,
          providerFooter: result.providerFooter,
          submittedAt: new Date(),
          lastError: null,
        },
      });
      this.logger.debug(
        `Receipt ${receipt.orderNumber} submitted: MARK=${result.mark}`,
      );
    } catch (err) {
      await this.recordSubmissionFailure(receipt, err);
    }
  }

  /** One failure = retry++ below MAX_RETRIES, otherwise FAILED. */
  private async recordSubmissionFailure(
    receipt: { id: string; orderNumber: string; retryCount?: number | null },
    err: unknown,
  ): Promise<void> {
    const errMsg = err instanceof Error ? err.message : String(err);
    const newRetryCount = (receipt.retryCount ?? 0) + 1;

    if (newRetryCount >= MAX_RETRIES) {
      await this.prisma.myDataReceipt.update({
        where: { id: receipt.id },
        data: {
          status: 'FAILED',
          retryCount: newRetryCount,
          lastError: errMsg.slice(0, 1000),
        },
      });
      this.logger.error(
        `Receipt ${receipt.orderNumber} permanently FAILED after ${newRetryCount} retries: ${errMsg}`,
      );
    } else {
      await this.prisma.myDataReceipt.update({
        where: { id: receipt.id },
        data: {
          retryCount: newRetryCount,
          lastError: errMsg.slice(0, 1000),
        },
      });
      this.logger.warn(
        `Failed to submit receipt ${receipt.orderNumber} (retry ${newRetryCount}/${MAX_RETRIES}): ${errMsg}`,
      );
    }
  }

  // ─── Core: REST-Aufruf an die CloudCashbox SaaS ─────────────────────────────

  /** Is this receipt one of the DailyOperations closing cases (2010-2013)? */
  private isClosingCase(receiptCase: bigint): boolean {
    const txcc = Number(receiptCase & 0xffffn);
    return txcc >= 0x2010 && txcc <= 0x2013;
  }

  /**
   * Übermittelt einen Beleg über die fiskaltrust PosSystem API v2.
   * POST /v2/sign → gibt MARK, UID, QR-Code etc. zurück.
   * Idempotency: x-operation-id is stable per receipt (not per attempt) and
   * the body is deterministic (cbReceiptMoment pinned), so a retry after a
   * lost response returns the stored result instead of a second document.
   */
  private async submitReceipt(
    receipt: {
      id: string;
      orderId: string;
      orderNumber: string;
      receiptCase: bigint;
      amounts: string;
      chargeItems: string;
      payItems: string;
      tableArea: string | null;
      totalAmount: Prisma.Decimal;
      cbReceiptMoment: Date;
      documentType?: string;
      originalReceiptId?: string | null;
      closingDate?: Date | null;
    },
    cfg?: ResolvedMyDataConfig,
  ): Promise<ReceiptMyData> {
    // Callers pass the branch-resolved config; without one (legacy callers)
    // the env-only config applies, preserving the pre-DB behavior.
    const resolved = cfg ?? this.envConfig();
    // Stored line items may be in either shape: rows written before the v2
    // field fix carry ftChargeLine/ftChargeText/ftChargeAmount, newer rows
    // carry Quantity/Amount/VATRate. Normalize to the v2 model here so
    // already-queued receipts submit with real amounts instead of Amount=0.
    //
    // Rows queued before VATRate was transmitted carry no rate at all. The rate
    // codes in ftChargeItemCase are not percentages, so deriving the percentage
    // from them is guesswork — instead read the real rates from the order.
    const storedItems: any[] = JSON.parse(receipt.chargeItems);
    const missingRate = storedItems.some((ci) => ci.VATRate == null);
    const orderRates: number[] = missingRate
      ? (
          await this.prisma.orderItem.findMany({
            where: { orderId: receipt.orderId },
            orderBy: { id: 'asc' },
            select: { taxRateSnapshot: true },
          })
        ).map((i) => Number(i.taxRateSnapshot))
      : [];

    const chargeItems: FtChargeItem[] = storedItems.map(
      (ci: any, idx: number) => {
        const vatRate = Number(ci.VATRate ?? orderRates[idx] ?? 0);
        // Keep only the global flags (discount, void, …) from the stored case;
        // the country/version/VAT parts are rebuilt from the real rate, because
        // queued rows carry a V code from a wrong percentage mapping.
        // Keep the global flags (gggg) AND the stored Type-of-Service nibble:
        // gggg carries discount/void semantics; S (tip, delivery, goods) must
        // survive the rebuild, otherwise a Tip line (S=3) resubmits as plain
        // zero-rated goods.
        const storedFlags = ci.ftChargeItemCase
          ? BigInt(ci.ftChargeItemCase) & 0xffff00f0n
          : 0n;
        const baseCase = this.chargeItemCase(vatRate);
        return {
          Quantity: Number(ci.Quantity ?? 1),
          Description: String(ci.Description ?? ci.ftChargeText ?? ''),
          Amount: Number(ci.Amount ?? ci.ftChargeAmount ?? 0),
          VATRate: vatRate,
          Position: Number(ci.Position ?? ci.ftChargeLine ?? idx + 1),
          ftChargeItemCase:
            baseCase === undefined
              ? undefined
              : (baseCase & ~0xf0n) | storedFlags,
        };
      },
    );
    const payItems: FtPayItem[] = JSON.parse(receipt.payItems).map(
      (pi: any, idx: number) => ({
        Description: String(pi.Description ?? pi.ftPayText ?? ''),
        Amount: Number(pi.Amount ?? pi.ftPayAmount ?? 0),
        Position: Number(pi.Position ?? pi.ftPayLine ?? idx + 1),
        ftPayItemCase: this.repairPayItemCase(
          pi.ftPayItemCase ? BigInt(pi.ftPayItemCase) : undefined,
        ),
        // Terminal data written at checkout (provider signature + AADE
        // transaction id) rides on the pay item it belongs to. Bad shapes are
        // skipped rather than aborting the submission — a missing signature
        // fails at the middleware with a clear error, a corrupt row should
        // not take the whole batch down.
        ...terminalCaseData(pi.ftPayItemCaseData),
      }),
    );

    // v2 requires sum(chargeItems) == sum(payItems); fiskaltrust's basic
    // receipt check reports a mismatch on the receipt. Receipts queued before
    // discounts were transmitted carry the gross item sum but the discounted
    // payment, so reconcile with an explicit negative discount line instead of
    // shipping a receipt that fails validation.
    const chargeSum = chargeItems.reduce((sum, ci) => sum + ci.Amount, 0);
    const paySum = payItems.reduce((sum, pi) => sum + pi.Amount, 0);
    const reconciliation = Math.round((paySum - chargeSum) * 100) / 100;
    if (reconciliation < 0) {
      const largest = chargeItems.reduce(
        (max, ci) => (ci.Amount > max.Amount ? ci : max),
        chargeItems[0],
      );
      chargeItems.push({
        Quantity: 1,
        Description: 'Discount',
        Amount: reconciliation,
        VATRate: largest.VATRate,
        Position: chargeItems.length + 1,
        ftChargeItemCase: this.chargeItemCase(largest.VATRate)! | DISCOUNT_FLAG,
      });
    }

    const body: FtPosRequest = {
      // PosSystem API v2 validates ftCashBoxID/ftQueueID as GUIDs — header
      // auth already scopes the request, body must carry the cashbox GUID.
      ftCashBoxID: resolved.cashboxId,
      ftQueueID: resolved.queueId,
      // Stable software identity for the Portal's basic receipt validation
      // ("receipts should include the PosSystemId"). Overridable via env.
      ftPosSystemId:
        this.config.get<string>('MYDATA_POS_SYSTEM_ID') ??
        'df9dc44c-18ef-41c6-bf7e-c84ca65d0190',
      cbTerminalID: 'estiasipos-backend',
      cbReceiptReference: receipt.orderNumber,
      // Reuse the original checkout moment so the Belegzeitstempel doesn't drift on retry.
      cbReceiptMoment: receipt.cbReceiptMoment.toISOString(),
      ftReceiptCase: receipt.receiptCase,
      // v2 takes one gross total; the sum of the charge items is the fallback
      // when no explicit amount is available.
      cbReceiptAmount:
        Number(receipt.totalAmount) ||
        chargeItems.reduce((sum, ci) => sum + ci.Amount, 0),
      cbChargeItems: chargeItems,
      cbPayItems: payItems,
    };

    if (receipt.tableArea) {
      body.cbArea = receipt.tableArea.slice(0, 50);
    }

    // A refund references the sale it reverses. Without the reference myDATA
    // records an unrelated return instead of a correction of that document, and
    // the original sale stays unmatched in the fiscal records.
    if (receipt.documentType === 'REFUND' && receipt.originalReceiptId) {
      const original = await this.prisma.myDataReceipt.findUnique({
        where: { id: receipt.originalReceiptId },
        select: { orderNumber: true, mark: true },
      });
      if (original?.orderNumber) {
        body.cbPreviousReceiptReference = original.orderNumber;
      }
      if (original?.mark) {
        // The sale may still lack a MARK when both receipts are queued in the
        // same batch; then only the local reference travels and the Middleware
        // resolves it from its own journal.
        body.ftReceiptCaseData = {
          GR: { PreviousReceiptReference: { invoiceMark: original.mark } },
        };
      }
    }

    // Serialize BigInt Int64 cases as raw JSON numbers.
    // fiskaltrust v2 deserializes ftChargeItemCase etc. as System.Int64 and
    // rejects quoted strings. A replacer returning a string would emit quotes,
    // so bigints are encoded as @n:<digits> placeholders and unquoted below.
    const jsonBody = JSON.stringify(body, (_k, v) =>
      typeof v === 'bigint' ? `@n:${v.toString()}` : v,
    ).replace(/"@n:(\d+)"/g, '$1');

    const res = await fetch(`${resolved.providerUrl}/v2/sign`, {
      method: 'POST',
      // Stable per receipt: x-operation-id is the provider idempotency key.
      // A fresh UUID per attempt re-executed a request the middleware had
      // already processed whenever the response was lost — a duplicated
      // fiscal document. The same id makes the provider return the stored
      // result instead of signing again.
      headers: this.authHeadersFor(
        resolved,
        MyDataService.operationIdFor(receipt.id),
      ),
      body: jsonBody,
      signal: AbortSignal.timeout(API_TIMEOUT),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      // The body can echo the request; keep lastError short and log the rest.
      if (text)
        this.logger.warn(`myDATA /v2/sign error body: ${text.slice(0, 500)}`);
      throw new Error(
        `CloudCashbox POST /v2/sign failed: ${res.status} ${res.statusText}`,
      );
    }

    // Read the body as text so uint64 fields can be read at full precision.
    // JSON.parse turns 0x4752200000000000 into a double and loses the last
    // digits, which is how a READY queue ends up looking like it has an error
    // flag set.
    const rawResponse = await this.readRawBody(res);
    const data: FtPosResponse = JSON.parse(rawResponse);
    const exactState = rawResponse.match(/"ftState"\s*:\s*"?(\d+)"?/)?.[1];

    // The payloads in the wild use three different spellings for the same two
    // fields: the v2 spec says data/caption, the C# model says
    // ftSignature/ftSignatureCaption, and the sandbox actually returns
    // Data/Caption. Accept all of them, otherwise a real MARK would be read as
    // an empty string and the receipt would look unsigned.
    const sigs: FtSignature[] = (data.ftSignatures ?? []).map((s: any) => ({
      ...s,
      ftSignature: s.ftSignature ?? s.data ?? s.Data ?? '',
      ftSignatureCaption: s.ftSignatureCaption ?? s.caption ?? s.Caption ?? '',
    }));

    // Parse signature items.
    // ftSignatureType is Int64 (country-coded). JSON.parse may lose precision.
    // We match by SignatureCase (low 12 bits) first, then by caption as fallback.

    const findSig = (
      sss: number,
      captionFallback: string,
    ): FtSignature | undefined =>
      matchSigByCase(sigs, sss) ?? matchSigByCaption(sigs, captionFallback);

    const qrSig = findSig(0x001, 'fiskaltrust.gr');
    const markSig = findSig(0x014, 'invoiceMark');
    const uidSig = findSig(0x013, 'invoiceUid');
    const authSig = findSig(0x015, 'authenticationCode');
    const udiSig = findSig(0x012, 'μοναδικός');
    const failureSig = findSig(0x016, 'Transmission Failure');
    const providerSig = findSig(0x011, 'ProviderSignature');

    const mark = markSig?.ftSignature ?? '';

    // A closing receipt is a DailyOperations receipt, not a sale. Greece books
    // it as a no-op: the Middleware journals and chains it and answers with a
    // normal state, but no myDATA document (and therefore no MARK) exists. Treat
    // a MARK-less but successful response as the expected outcome here.
    if (!mark && this.isClosingCase(receipt.receiptCase)) {
      this.logger.log(
        `Closing receipt ${receipt.orderNumber} journaled (${data.ftReceiptIdentification ?? `row ${data.ftQueueRow ?? '?'}`}); ` +
          'Greece creates no myDATA document for a closing.',
      );
      return {
        qrCodeUrl: qrSig?.ftSignature ?? '',
        mark: '',
        uid: uidSig?.ftSignature ?? '',
        authenticationCode: authSig?.ftSignature ?? '',
        uniqueDocumentIdentifier: udiSig?.ftSignature ?? '',
        receiptIdentification: data.ftReceiptIdentification ?? '',
        queueItemId: data.ftQueueItemID ?? '',
        queueRow: data.ftQueueRow ?? null,
        receiptNumber: 0,
        timestamp: data.ftReceiptMoment ?? new Date().toISOString(),
        hash: '',
        transmissionFailure: !!failureSig,
        providerFooter: providerSig?.ftSignatureCaption ?? null,
        sandbox: resolved.providerUrl.includes('sandbox'),
      };
    }

    if (!mark) {
      // The GR docs say sandbox queues echo the raw myDATA request/response in
      // ftStateData. That XML is useful for debugging a rejected field, but it
      // carries the receipt's issuer/customer data, and this error string is
      // persisted to MyDataReceipt.lastError and logged. So: full detail only
      // to the log, and only for a sandbox receipt (no real customer data);
      // the persisted message stays short and payload-free.
      const stateData = (data as { ftStateData?: unknown }).ftStateData;
      const stateDataText =
        typeof stateData === 'string'
          ? stateData
          : stateData === undefined || stateData === null
            ? ''
            : JSON.stringify(stateData);

      const ftState = exactState ?? data.ftState ?? '<none>';
      if (this.isSandboxFor(resolved)) {
        this.logger.warn(
          'myDATA sandbox: response carried no MARK. ' +
            `ftState: ${ftState}. ` +
            `Raw ftSignatures: ${sigs.map((s) => JSON.stringify(s)).join(' | ') || '<none>'}. ` +
            `Booked charge items: ${JSON.stringify(data.ftChargeItems ?? [])}. ` +
            `Booked pay items: ${JSON.stringify(data.ftPayItems ?? [])}. ` +
            `ftStateData: ${stateDataText ? stateDataText.slice(0, 6000) : '<none>'}.`,
        );
      }
      throw new Error(
        'CloudCashbox returned no MARK — myDATA submission may have failed. ' +
          `ftState: ${ftState}. ` +
          (this.isSandboxFor(resolved)
            ? 'Full provider payload is in the server log (sandbox).'
            : ''),
      );
    }

    return {
      qrCodeUrl: qrSig?.ftSignature ?? '',
      mark,
      uid: uidSig?.ftSignature ?? '',
      authenticationCode: authSig?.ftSignature ?? '',
      uniqueDocumentIdentifier: udiSig?.ftSignature ?? '',
      receiptIdentification: data.ftReceiptIdentification ?? '',
      queueItemId: data.ftQueueItemID ?? '',
      queueRow: data.ftQueueRow ?? null,
      receiptNumber: 0,
      timestamp: data.ftReceiptMoment ?? new Date().toISOString(),
      hash: '',
      transmissionFailure: !!failureSig,
      providerFooter: providerSig?.ftSignatureCaption ?? null,
      sandbox: resolved.providerUrl.includes('sandbox'),
    };
  }

  // ─── Bon-Druck: QR-Code-Daten abrufen ──────────────────────────────────────

  /**
   * Wird von escpos-receipt.ts aufgerufen, um die myDATA-Daten
   * für den Bon zu holen.
   */
  async getReceiptData(orderId: string): Promise<ReceiptMyData | null> {
    // documentType: SALE — a refund is a SUBMITTED receipt of its own on the
    // same order, and it is the newest row. Without this filter a reprinted
    // bill would show the refund document (negative totals, REFUND- number)
    // instead of the sale the guest is holding.
    const receipt = await this.prisma.myDataReceipt.findFirst({
      where: { orderId, status: 'SUBMITTED', documentType: 'SALE' },
      orderBy: { createdAt: 'desc' },
    });

    if (!receipt) return null;
    // Gate on the branch's resolved enablement (DB row first, env fallback):
    // a disabled branch must not keep serving stored fiscal data to printers.
    const cfg = await this.resolveConfig(receipt.branchId);
    if (!this.isEnabledFor(cfg)) return null;

    return {
      qrCodeUrl: receipt.qrCodeUrl ?? '',
      mark: receipt.mark ?? '',
      uid: receipt.uid ?? '',
      authenticationCode: receipt.authenticationCode ?? '',
      uniqueDocumentIdentifier: receipt.uniqueDocumentIdentifier ?? '',
      receiptIdentification: receipt.ftReceiptIdentification ?? '',
      queueItemId: receipt.ftQueueItemID ?? '',
      queueRow: receipt.ftQueueRow ?? null,
      receiptNumber: receipt.ftReceiptNumber ?? 0,
      timestamp: receipt.ftTimestamp?.toISOString() ?? '',
      hash: receipt.ftHash ?? '',
      transmissionFailure: receipt.transmissionFailure,
      providerFooter: receipt.providerFooter,
      sandbox: receipt.sandbox,
    };
  }

  // ─── Stornierung (CancelInvoice) ───────────────────────────────────────────

  /**
   * Storniert einen bereits übermittelten Beleg bei myDATA.
   * PosSystem API v2 hat keinen separaten Cancel-Endpunkt — Storno ist ein
   * Beleg mit Void-Receipt-Case via POST /v2/sign.
   */
  async cancelReceipt(orderId: string, reason?: string): Promise<void> {
    // Void applies to the sale document. With a refund on the same order this
    // row would otherwise be the refund, and "cancelling" it would void the
    // correction instead of the sale.
    const original = await this.prisma.myDataReceipt.findFirst({
      where: { orderId, status: 'SUBMITTED', documentType: 'SALE' },
      orderBy: { createdAt: 'desc' },
    });
    if (!original) {
      // Legacy behavior: with the integration disabled a cancel is a no-op;
      // enabled but without a submitted receipt it is an error.
      if (this.envDisabled()) return;
      throw new BadRequestException(
        `No submitted receipt found for order ${orderId} to cancel`,
      );
    }
    const cfg = await this.resolveConfig(original.branchId);
    if (!this.isEnabledFor(cfg)) return;

    if (!original.mark) {
      throw new BadRequestException(
        `No submitted receipt found for order ${orderId} to cancel`,
      );
    }

    this.logger.log(
      `Cancelling receipt ${original.orderNumber} (MARK=${original.mark})...`,
    );

    const cancelBody = {
      ftCashBoxID: cfg.cashboxId,
      ...(cfg.queueId ? { ftQueueID: cfg.queueId } : {}),
      cbReceiptReference: `CANCEL-${original.orderNumber}`,
      cbReceiptMoment: new Date().toISOString(),
      // v2 field name, and Int64 must travel unquoted (see submitReceipt).
      ftReceiptCase: `@n:${RECEIPT_CASE_VOID.toString()}`,
      ftReceiptCaseData: {
        GR: {
          PreviousReceiptReference: {
            // MARK stays a string — it is a 15-digit AADE number and converting
            // to Number risks precision loss (wrong receipt cancelled).
            invoiceMark: original.mark,
          },
        },
      },
      cbNote: reason ?? 'Storno',
    };

    const cancelRes = await fetch(`${cfg.providerUrl}/v2/sign`, {
      method: 'POST',
      // Stable per receipt, like submitReceipt: a retried cancel after a lost
      // response must return the stored result, not void the document twice.
      headers: this.authHeadersFor(
        cfg,
        MyDataService.operationIdFor(`${original.id}:cancel`),
      ),
      // Same Int64 unquoting as submitReceipt: ftReceiptCase must arrive as a
      // raw JSON number, so the @n: placeholder is stripped of its quotes.
      body: JSON.stringify(cancelBody).replace(/"@n:(\d+)"/g, '$1'),
      signal: AbortSignal.timeout(API_TIMEOUT),
    });
    const res = cancelRes;

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        `CloudCashbox POST /v2/sign (cancel) failed: ${res.status} ${res.statusText} — ${text.slice(0, 500)}`,
      );
    }

    const data: FtPosResponse = await res.json();
    // Same field-name normalization as submitReceipt — the sandbox returns
    // Data/Caption, the v2 spec data/caption, the C# model ftSignature*.
    const sigs: FtSignature[] = (data.ftSignatures ?? []).map((s: any) => ({
      ...s,
      ftSignature: s.ftSignature ?? s.data ?? s.Data ?? '',
      ftSignatureCaption: s.ftSignatureCaption ?? s.caption ?? s.Caption ?? '',
    }));

    const cancelMarkSig =
      matchSigByCase(sigs, 0x014) ?? matchSigByCaption(sigs, 'invoiceMark');
    const cancelMark = cancelMarkSig?.ftSignature ?? null;

    // BSI F3: atomare Transition, kein doppelt-Cancelled. Der Provider
    // dedupliziert über den stabilen x-operation-id (original.id:cancel);
    // lokal schützt das CAS dagegen, dass eine parallele Cancel-Anfrage nach
    // der gleichen Original-Zeile den Status zweimal setzt oder die
    // Cancellation zweimal auditiert.
    const cancelled = await this.prisma.myDataReceipt.updateMany({
      where: { id: original.id, status: 'SUBMITTED' },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelMark,
      },
    });
    if (cancelled.count === 0) {
      // Another caller already cancelled this receipt between our read and
      // our POST — treat as a no-op rather than a double cancellation.
      this.logger.log(
        `Receipt ${original.orderNumber} was already cancelled concurrently — no-op`,
      );
      return;
    }

    await this.audit.record({
      userId: 'system',
      action: 'mydata.cancel_receipt',
      entity: 'MyDataReceipt',
      entityId: original.id,
      metadata: {
        orderNumber: original.orderNumber,
        originalMark: original.mark,
        cancelMark,
      },
    });

    this.logger.log(
      `Receipt ${original.orderNumber} cancelled (cancel MARK=${cancelMark})`,
    );
  }

  // ─── Hilfsfunktionen ────────────────────────────────────────────────────────

  /**
   * Builds the ftChargeItemCase for a line from its VAT percentage.
   *
   * The V nibble must be a real rate code — an explicit 0 ("Unknown") is
   * rejected with "The VAT Rate ... with VAT type 0x0000-Unknown ... is not
   * supported". For a rate that does not exist in Greece the field is omitted
   * instead: the documented fallback then uses VATRate at the point of sale,
   * and the caller has already logged the bad master data.
   */
  private chargeItemCase(vatRate: number): bigint | undefined {
    const code = VAT_CODE_BY_RATE.get(vatRate);
    if (code === undefined) return undefined;
    return CHARGE_ITEM_BASE | code;
  }

  /**
   * Builds the ftPayItemCase for a tender.
   *
   * The payment type byte has to match what the money actually was:
   *   CASH -> PP=01 cash
   *   CARD -> PP=04 POS/e-POS (card terminal)
   *   IRIS, BANK_TRANSFER, UPI, WALLET -> PP=0A bank transfer; the middleware
   *            resolves the IRIS sub-type from the pay item's Description
   *            ("IRIS"), the rest files under myDATA payment type 8
   *
   * GIFT_CARD, STORE_CREDIT and OTHER stay on PP=04 as before: there is no
   * dedicated GR payment type for house tender, and silently re-labeling one
   * into a bank payment would be equally wrong. The method itself stays
   * visible in the pay item's ftPayItemDescription either way.
   */
  private payItemCase(method: string): bigint {
    if (method === 'CASH') return PAY_CASH;
    if (
      method === 'IRIS' ||
      method === 'BANK_TRANSFER' ||
      method === 'UPI' ||
      method === 'WALLET'
    )
      return PAY_IRIS;
    return PAY_CARD;
  }

  /**
   * Rebuilds a stored payment case value with the country code and version
   * nibble forced to their correct positions.
   *
   * Receipts queued before the constant fix carry 0x6752… instead of 0x4752…:
   * the old mask set bit 61 and ORed it into the country code, so fiskaltrust
   * rejects the value as an invalid case. The global flags are preserved.
   */
  private repairPayItemCase(itemCase: bigint | undefined): bigint | undefined {
    if (!itemCase) return undefined;

    const version = COUNTRY_GR | 0x0000200000000000n;
    const flags = itemCase & 0xffff0000n; // gggg (void, refund, …)

    // xxPP: the payment type byte. The pre-fix code encoded card as 0x10, which
    // is not a defined GR payment type — POS/e-POS is 04.
    let pp = Number(itemCase & 0xffn);
    if (pp === 0x10) pp = 0x04;
    return version | flags | BigInt(pp);
  }

  /**
   * Statistik für das Admin-Dashboard.
   */
  async stats(restaurantId: string, branchId?: string) {
    // Every count is scoped to the caller's restaurant. Without this a
    // reports.access user from one tenant saw the fiscal totals of all
    // restaurants on the instance (branchId is nullable, and `{}` matches
    // every row). MyDataReceipt has no restaurantId column, so the branch
    // list of the restaurant is the tenant boundary.
    const branches = await this.prisma.branch.findMany({
      where: { restaurantId, ...(branchId ? { id: branchId } : {}) },
      select: { id: true },
    });
    const where = { branchId: { in: branches.map((b) => b.id) } };
    const [total, submitted, pending, failed, cancelled] = await Promise.all([
      this.prisma.myDataReceipt.count({ where }),
      this.prisma.myDataReceipt.count({
        where: { ...where, status: 'SUBMITTED' },
      }),
      this.prisma.myDataReceipt.count({
        where: { ...where, status: 'PENDING' },
      }),
      this.prisma.myDataReceipt.count({
        where: { ...where, status: 'FAILED' },
      }),
      this.prisma.myDataReceipt.count({
        where: { ...where, status: 'CANCELLED' },
      }),
    ]);

    return { total, submitted, pending, failed, cancelled };
  }
}
