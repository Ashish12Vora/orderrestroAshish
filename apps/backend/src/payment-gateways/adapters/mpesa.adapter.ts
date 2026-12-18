import { createHash } from 'crypto';
import {
  GatewayError,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type GatewayContext,
  type PaymentGatewayAdapter,
  type RemoteStatus,
  type TestOutcome,
  type VerifiedWebhook,
} from './adapter';
import { basicAuth, gatewayFetch } from './http';
import { fromMinor, toMinor } from '../money';

// M-Pesa (Safaricom Daraja) STK Push, a.k.a. Lipa na M-Pesa Online. Docs:
//   https://developer.safaricom.co.ke/APIs/MpesaExpressSimulate
//   https://developer.safaricom.co.ke/APIs/MpesaExpressQuery
//
// The payer is never sent to a page: Daraja pushes a PIN prompt to their phone
// and we learn the result by asking Daraja (STK Query) or from the callback.
// Callbacks are unsigned, so - per the adapter contract - the callback only
// names the payment and the outcome always comes from `fetchStatus`.
const SANDBOX = 'https://sandbox.safaricom.co.ke';
const LIVE = 'https://api.safaricom.co.ke';
// Safaricom's documented sandbox paybill. Only a fallback in Test mode.
const SANDBOX_SHORTCODE = '174379';
// Daraja access tokens last an hour; refresh well before that.
const TOKEN_TTL_MS = 55 * 60_000;
const TOKEN_SAFETY_MS = 60_000;
// Dedup/amount caches are per process and small; drop the oldest beyond this.
const MAX_CACHED = 2_000;

const base = (c: GatewayContext) => (c.mode === 'TEST' ? SANDBOX : LIVE);

interface CachedToken {
  value: string;
  expiresAt: number;
}

// Keyed by a hash of the credentials (so a key is never itself a map key),
// scoped per mode. A different consumer key/secret simply misses the cache.
const tokens = new Map<string, CachedToken>();

// The STK Query response carries no amount, so remember what we asked for when
// we created the prompt. A hit proves the amount Daraja prompted for, because
// Daraja only reports success for the amount in that request.
const stkAmounts = new Map<string, number>();

const remember = <T>(m: Map<string, T>, key: string, value: T) => {
  m.set(key, value);
  if (m.size > MAX_CACHED) {
    const oldest = m.keys().next().value as string | undefined;
    if (oldest !== undefined) m.delete(oldest);
  }
};

const tokenKey = (c: GatewayContext) =>
  createHash('sha256')
    .update(
      `${c.mode}\u0000${c.credentials.consumerKey}\u0000${c.credentials.consumerSecret}`,
    )
    .digest('hex');

const NAIROBI = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Nairobi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Daraja wants YYYYMMDDHHmmss in East Africa Time, not the server's clock zone. */
function timestamp(at: Date = new Date()): string {
  const p: Record<string, string> = {};
  for (const { type, value } of NAIROBI.formatToParts(at)) p[type] = value;
  return `${p.year}${p.month}${p.day}${p.hour}${p.minute}${p.second}`;
}

/**
 * 0712 345 678, +254712345678, 254712345678 and 712345678 all become
 * 254712345678. M-Pesa also issues 01x numbers, so both 2547 and 2541 pass.
 */
export function normalizeMpesaPhone(
  raw: string | undefined | null,
): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (!digits) return null;
  let n = digits;
  if (n.startsWith('00254')) n = n.slice(2);
  if (n.startsWith('2540')) n = `254${n.slice(4)}`;
  else if (n.startsWith('0')) n = `254${n.slice(1)}`;
  else if (!n.startsWith('254') && n.length === 9) n = `254${n}`;
  return /^254[17]\d{8}$/.test(n) ? n : null;
}

/** Daraja takes whole shillings only; bills carry cents. */
const chargeShillings = (currency: string, amountMinor: number): number => {
  if (currency.toUpperCase() !== 'KES') {
    throw new GatewayError('M-Pesa only accepts Kenyan shillings (KES)', 400);
  }
  const whole = Math.round(fromMinor(amountMinor, 'KES'));
  if (!(whole >= 1)) throw new GatewayError('M-Pesa needs at least KES 1', 400);
  return whole;
};

const shortCode = (c: GatewayContext): string => {
  const s = (c.credentials.shortcode ?? '').trim();
  if (s) {
    if (!/^\d{5,7}$/.test(s)) {
      throw new GatewayError(
        'The M-Pesa short code must be 5 to 7 digits',
        400,
      );
    }
    return s;
  }
  if (c.mode === 'TEST') return SANDBOX_SHORTCODE;
  throw new GatewayError(
    'M-Pesa needs your paybill short code for live payments',
    400,
  );
};

const password = (shortcode: string, passkey: string, ts: string) =>
  Buffer.from(`${shortcode}${passkey}${ts}`).toString('base64');

/** A cached token, fetched when missing or expired. */
async function accessToken(c: GatewayContext): Promise<string> {
  const key = tokenKey(c);
  const hit = tokens.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const fresh = await requestToken(c);
  remember(tokens, key, fresh);
  return fresh.value;
}

/** Always hits Daraja: used by testConnection so a cached token cannot mask bad keys. */
async function requestToken(c: GatewayContext): Promise<CachedToken> {
  const r = await gatewayFetch<{
    access_token?: string;
    expires_in?: string | number;
  }>(`${base(c)}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: {
      Authorization: basicAuth(
        c.credentials.consumerKey,
        c.credentials.consumerSecret,
      ),
    },
  });
  if (!r.access_token) {
    throw new GatewayError('Safaricom returned no access token');
  }
  const reported = (Number(r.expires_in) || 3600) * 1000 - TOKEN_SAFETY_MS;
  return {
    value: r.access_token,
    expiresAt: Date.now() + Math.min(TOKEN_TTL_MS, Math.max(0, reported)),
  };
}

interface StkPushResponse {
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResponseCode?: string | number;
  ResponseDescription?: string;
  CustomerMessage?: string;
  errorCode?: string;
  errorMessage?: string;
}

interface StkQueryResponse {
  ResponseCode?: string | number;
  ResponseDescription?: string;
  ResultCode?: string | number;
  ResultDesc?: string;
  CheckoutRequestID?: string;
  errorCode?: string;
  errorMessage?: string;
}

const pending = (providerRef: string): RemoteStatus => {
  const amountMinor = stkAmounts.get(providerRef) ?? 0;
  return {
    state: 'PENDING',
    paidMinor: 0,
    requestedMinor: amountMinor,
    currency: 'KES',
    reference: null,
    providerPaymentId: null,
  };
};

/** The callback is unsigned, so it is only mined for the id it names. */
function callbackCheckoutId(raw: string): string | null {
  try {
    const body = JSON.parse(raw) as {
      Body?: { stkCallback?: { CheckoutRequestID?: unknown } };
    };
    const id = body.Body?.stkCallback?.CheckoutRequestID;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

export const mpesaAdapter: PaymentGatewayAdapter = {
  key: 'mpesa',
  name: 'M-Pesa',
  docsUrl: 'https://developer.safaricom.co.ke/APIs/MpesaExpressSimulate',
  integration: 'Safaricom Daraja STK Push (Lipa na M-Pesa)',
  requiresCustomerPhone: true,
  limitations: [
    'Manual refunds only via Safaricom Portal.',
    'Daraja does not sign callbacks, so a callback only triggers a server-side STK Query; it never decides the outcome itself.',
    'The STK Query response has no amount or receipt number. The amount is remembered per CheckoutRequestID in memory, so a payment confirmed after a backend restart is flagged for review instead of being settled automatically.',
    'Daraja takes whole shillings. A bill with cents is charged the rounded amount and flagged for review, because the confirmed amount no longer matches the bill exactly.',
    'Only Paybill short codes are supported. Buy Goods (till) numbers are not.',
    'The callback URL must be reachable by Safaricom: public HTTPS on port 443.',
  ],
  fields: [
    {
      key: 'consumerKey',
      label: 'Consumer key',
      secret: true,
      required: true,
      help: 'Daraja portal → your app → Keys. The sandbox and live apps have different keys.',
    },
    {
      key: 'consumerSecret',
      label: 'Consumer secret',
      secret: true,
      required: true,
      help: 'Used with the consumer key to fetch an access token (valid for one hour).',
    },
    {
      key: 'passkey',
      label: 'Lipa na M-Pesa passkey',
      secret: true,
      required: true,
      help: 'Daraja portal → Lipa na M-Pesa Online → Passkey. Used to sign each STK request.',
    },
    {
      key: 'shortcode',
      label: 'Paybill short code',
      secret: false,
      required: false,
      help: 'Your paybill number (5 to 7 digits). Left empty in Test mode it uses Safaricom’s sandbox paybill 174379.',
      validate: (v) =>
        v.trim() === '' || /^\d{5,7}$/.test(v.trim())
          ? null
          : 'A short code is 5 to 7 digits',
    },
    {
      key: 'environment',
      label: 'Environment (sandbox or live)',
      secret: false,
      required: true,
      help: 'Must match the Test/Live switch above. It is checked so a sandbox key cannot be used against live M-Pesa, or the other way round.',
      validate: (v, mode) => {
        const got = v.trim().toLowerCase();
        if (got !== 'sandbox' && got !== 'live') {
          return 'Use sandbox or live';
        }
        const want = mode === 'TEST' ? 'sandbox' : 'live';
        return got === want
          ? null
          : `This connection is in ${mode} mode, so environment must be ${want}`;
      },
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      // A token only proves the consumer key and secret; the passkey and short
      // code are validated when the first STK push is sent.
      await requestToken(ctx);
      return {
        ok: true,
        message: 'Safaricom accepted the consumer key and secret.',
      };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const phone = normalizeMpesaPhone(i.customer?.phone);
    if (!phone) {
      throw new GatewayError(
        'M-Pesa needs the customer’s Kenyan mobile number (07xx or 01xx)',
        400,
      );
    }
    const amount = chargeShillings(i.currency, i.amountMinor);
    const shortcode = shortCode(ctx);
    const ts = timestamp();
    const token = await accessToken(ctx);
    const r = await gatewayFetch<StkPushResponse>(
      `${base(ctx)}/mpesa/stkpush/v1/processrequest`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: shortcode,
          Password: password(shortcode, ctx.credentials.passkey, ts),
          Timestamp: ts,
          TransactionType: 'CustomerPayBillOnline',
          Amount: amount,
          PartyA: phone,
          PartyB: shortcode,
          PhoneNumber: phone,
          CallBackURL: i.notifyUrl,
          // Daraja caps both fields (12 and 13 characters).
          AccountReference: i.reference.slice(0, 12),
          TransactionDesc: i.description.slice(0, 13),
        }),
      },
    );
    if (r.ResponseCode !== undefined && String(r.ResponseCode) !== '0') {
      throw new GatewayError(
        r.ResponseDescription ?? 'Safaricom rejected the STK push',
        400,
      );
    }
    if (!r.CheckoutRequestID) {
      throw new GatewayError(
        r.errorMessage ?? 'Safaricom returned no CheckoutRequestID',
      );
    }
    remember(stkAmounts, r.CheckoutRequestID, toMinor(amount, 'KES'));
    return {
      providerRef: r.CheckoutRequestID,
      checkoutUrl: null,
      type: 'push',
    };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const shortcode = shortCode(ctx);
    const ts = timestamp();
    const token = await accessToken(ctx);
    let r: StkQueryResponse;
    try {
      r = await gatewayFetch<StkQueryResponse>(
        `${base(ctx)}/mpesa/stkpushquery/v1/query`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            BusinessShortCode: shortcode,
            Password: password(shortcode, ctx.credentials.passkey, ts),
            Timestamp: ts,
            CheckoutRequestID: providerRef,
          }),
        },
      );
    } catch (e) {
      // While the prompt is still on the phone Daraja answers HTTP 500 with
      // "The transaction is being processed", which gatewayFetch cannot tell
      // apart from an unknown outcome. Anything without a definite status is
      // treated as still pending and asked again.
      if (e instanceof GatewayError && e.status === undefined) {
        return pending(providerRef);
      }
      throw e;
    }
    const code =
      r.ResultCode === undefined || r.ResultCode === null
        ? null
        : String(r.ResultCode);
    // 0 = paid, 1032 = cancelled by the customer, 1037 = prompt timed out.
    // Both 1032 and 1037 end up EXPIRED: neither paid the bill.
    const state: RemoteStatus['state'] =
      code === '0'
        ? 'PAID'
        : code === '1032'
          ? 'EXPIRED'
          : code === '1037'
            ? 'EXPIRED'
            : 'PENDING';
    // Unknown (e.g. after a restart): 0 makes the mismatch check flag the
    // payment for review instead of settling on a guessed amount.
    const amountMinor = stkAmounts.get(providerRef) ?? 0;
    return {
      state,
      paidMinor: state === 'PAID' ? amountMinor : 0,
      requestedMinor: amountMinor,
      currency: 'KES',
      // The query does not echo AccountReference, so there is no reference to
      // compare; the CheckoutRequestID already ties this to the payment row.
      reference: null,
      providerPaymentId: null,
    };
  },

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    // Deliberately cannot fail: Daraja sends no signature, so nothing here
    // proves the sender. The body only names a payment, and `refresh` then
    // asks Daraja for the outcome with the merchant's own credentials.
    return {
      eventId: createHash('sha256').update(rawBody).digest('hex'),
      providerRef: callbackCheckoutId(rawBody),
    };
  },
};
