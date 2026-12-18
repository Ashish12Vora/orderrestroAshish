import { createHmac, randomBytes, randomUUID } from 'crypto';
import {
  GatewayError,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type PaymentGatewayAdapter,
  type RefundInput,
  type RefundResult,
  type RemoteStatus,
  type TestOutcome,
  type VerifiedWebhook,
} from './adapter';
import { gatewayFetch } from './http';
import { fromMinor, toMinor } from '../money';

// iyzico Checkout Form (hosted payment page, Türkiye). Docs read 2026-12-10:
//   https://docs.iyzico.com/en/getting-started/preliminaries/authentication/hmacsha256-auth.md
//   https://docs.iyzico.com/en/payment-methods/checkoutform/cf-implementation/cf-initialize.md
//   https://docs.iyzico.com/en/payment-methods/checkoutform/cf-implementation/cf-retrieve.md
//   https://docs.iyzico.com/en/advanced/refund-and-cancel.md
// After the customer pays, iyzico's browser POSTs `token` to our callbackUrl.
// That token is only a handle: the result is always read back with the
// authenticated Retrieve call. The server-to-server webhook page could not be
// read, so no iyzico webhook is used.
const PROD = 'https://api.iyzipay.com';
const SANDBOX = 'https://sandbox-api.iyzipay.com';
const base = (mode: 'TEST' | 'LIVE') => (mode === 'TEST' ? SANDBOX : PROD);

/** IYZWSv2: HMAC-SHA256(randomKey + uriPath + body, secretKey) as hex, wrapped as documented. */
export function iyzicoHeaders(
  apiKey: string,
  secretKey: string,
  path: string,
  body: string,
  randomKey = randomBytes(8).toString('hex'),
) {
  const signature = createHmac('sha256', secretKey)
    .update(randomKey + path + body, 'utf8')
    .digest('hex');
  const authorization = Buffer.from(
    `apiKey:${apiKey}&randomKey:${randomKey}&signature:${signature}`,
    'utf8',
  ).toString('base64');
  return {
    Authorization: `IYZWSv2 ${authorization}`,
    'x-iyzi-rnd': randomKey,
    'Content-Type': 'application/json',
  };
}

interface IyzicoReply {
  status?: string;
  errorMessage?: string;
  retryable?: boolean;
  [k: string]: unknown;
}

async function call<T extends IyzicoReply>(
  ctx: { mode: 'TEST' | 'LIVE'; credentials: Record<string, string> },
  path: string,
  payload: unknown,
): Promise<T> {
  const body = JSON.stringify(payload);
  const r = await gatewayFetch<T>(`${base(ctx.mode)}${path}`, {
    method: 'POST',
    headers: iyzicoHeaders(
      ctx.credentials.apiKey ?? '',
      ctx.credentials.secretKey ?? '',
      path,
      body,
    ),
    body,
  });
  // iyzico can answer 200 with status "failure"; that is a definite refusal.
  if (r?.status !== 'success') {
    throw new GatewayError(
      typeof r?.errorMessage === 'string'
        ? r.errorMessage.slice(0, 200)
        : 'iyzico refused the request',
      r?.retryable ? undefined : 400,
    );
  }
  return r;
}

const price = (minor: number, currency: string) =>
  fromMinor(minor, currency).toFixed(2);

const required =
  (re: RegExp, msg: string) =>
  (v: string): string | null =>
    re.test(v) ? null : msg;

export const iyzicoAdapter: PaymentGatewayAdapter = {
  key: 'iyzico',
  name: 'iyzico',
  docsUrl:
    'https://docs.iyzico.com/en/payment-methods/checkoutform/cf-implementation/cf-initialize',
  integration: 'iyzico Checkout Form (hosted payment page)',
  currencies: ['TRY', 'USD', 'EUR', 'GBP', 'NOK', 'CHF'],
  limitations: [
    'iyzico requires buyer details on every payment. OrderRestro does not collect them in-store, so it sends the fixed buyer details you enter here (the customer’s phone is used when given). Ask iyzico which values are acceptable for your account.',
    'Installments are switched off (one payment only) so the amount charged always equals the bill.',
    'The paid state is read from iyzico after the customer returns; the value iyzico uses for a successful payment (SUCCESS) is not enumerated in its docs, so a payment stays Pending rather than settling if iyzico reports anything else.',
    'No iyzico server webhook is used (its page could not be read); the customer’s return and polling confirm payments.',
    'Refunds work per basket item through the API; iyzico documents no idempotency key, so a refund is never retried automatically.',
    'Whether your business can open an iyzico merchant account depends on iyzico; check with them.',
  ],
  fields: [
    {
      key: 'apiKey',
      label: 'API key',
      secret: true,
      required: true,
      help: 'iyzico merchant panel → Settings → Company settings → API keys. Use sandbox keys for Test mode.',
    },
    {
      key: 'secretKey',
      label: 'Secret key',
      secret: true,
      required: true,
      help: 'From the same page as the API key.',
    },
    {
      key: 'buyerIdentityNumber',
      label: 'Buyer identity number to send',
      secret: false,
      required: true,
      help: 'iyzico requires an identity number for every buyer. Enter the value iyzico told you to use when you do not collect it.',
      validate: required(/^\d{11}$/, 'Enter 11 digits'),
    },
    {
      key: 'buyerEmail',
      label: 'Buyer email to send',
      secret: false,
      required: true,
      help: 'Used when the customer’s email is unknown, e.g. your shop’s email.',
      validate: required(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email'),
    },
    {
      key: 'buyerPhone',
      label: 'Buyer phone to send',
      secret: false,
      required: true,
      help: 'Used when the customer gives no phone number. International format, e.g. +905350000000.',
      validate: required(
        /^\+?\d{10,15}$/,
        'Enter digits only, with country code',
      ),
    },
    {
      key: 'buyerCity',
      label: 'City to send',
      secret: false,
      required: true,
      help: 'Your shop’s city. Sent with the buyer and billing address.',
      validate: required(/^.{2,60}$/, 'Enter a city'),
    },
    {
      key: 'buyerAddress',
      label: 'Address to send',
      secret: false,
      required: true,
      help: 'Your shop’s address. Sent as the buyer’s registration and billing address.',
      validate: required(/^.{5,200}$/, 'Enter an address'),
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    // iyzico has no read-only ping we could confirm. A signed Retrieve of a
    // made-up token is refused either way, but a bad key/signature is refused
    // with an authentication message while a good one is refused as "unknown token".
    const path = '/payment/iyzipos/checkoutform/auth/ecom/detail';
    const body = JSON.stringify({ token: 'connection-check', locale: 'en' });
    try {
      const r = await gatewayFetch<IyzicoReply>(`${base(ctx.mode)}${path}`, {
        method: 'POST',
        headers: iyzicoHeaders(
          ctx.credentials.apiKey ?? '',
          ctx.credentials.secretKey ?? '',
          path,
          body,
        ),
        body,
      });
      const msg = typeof r?.errorMessage === 'string' ? r.errorMessage : '';
      if (/signature|api ?key|authori[sz]|credential|secret/i.test(msg)) {
        return { ok: false, message: msg.slice(0, 200) };
      }
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
    return {
      ok: true,
      message:
        'iyzico did not reject the keys. A real test payment is the only full check.',
    };
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const c = ctx.credentials;
    const total = price(i.amountMinor, i.currency);
    const name = (i.customer?.name ?? '').trim();
    const [first, ...rest] = name ? name.split(/\s+/) : ['Guest'];
    const address = {
      address: c.buyerAddress,
      contactName: name || 'Guest',
      city: c.buyerCity,
      country: 'Turkey',
    };
    const r = await call<
      IyzicoReply & { token?: string; paymentPageUrl?: string }
    >(ctx, '/payment/iyzipos/checkoutform/initialize/auth/ecom', {
      locale: 'en',
      conversationId: i.reference,
      basketId: i.reference,
      price: total,
      paidPrice: total,
      currency: i.currency,
      // One instalment only: instalment fees would make the charge exceed the bill.
      enabledInstallments: [1],
      // iyzico POSTs the token here from the customer's browser; the endpoint answers with a redirect.
      callbackUrl: `${i.notifyUrl}?gp=${encodeURIComponent(i.reference)}`,
      buyer: {
        id: i.reference,
        name: first,
        surname: rest.join(' ') || 'Guest',
        identityNumber: c.buyerIdentityNumber,
        email: c.buyerEmail,
        gsmNumber: i.customer?.phone?.replace(/[\s()-]/g, '') || c.buyerPhone,
        registrationAddress: c.buyerAddress,
        city: c.buyerCity,
        country: 'Turkey',
      },
      shippingAddress: address,
      billingAddress: address,
      basketItems: [
        {
          id: i.reference,
          name: i.description.slice(0, 100),
          category1: 'Food and beverage',
          itemType: 'VIRTUAL',
          price: total,
        },
      ],
    });
    if (!r.token || !r.paymentPageUrl) {
      throw new GatewayError('iyzico returned no payment page');
    }
    return { providerRef: r.token, checkoutUrl: r.paymentPageUrl };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const d = await call<
      IyzicoReply & {
        paymentStatus?: string;
        fraudStatus?: number | string;
        price?: number | string;
        paidPrice?: number | string;
        currency?: string;
        basketId?: string;
        paymentId?: string;
        itemTransactions?: { paymentTransactionId?: string | number }[];
      }
    >(ctx, '/payment/iyzipos/checkoutform/auth/ecom/detail', {
      locale: 'en',
      token: providerRef,
    });
    const currency = (d.currency ?? '').toUpperCase();
    const requestedMinor = toMinor(Number(d.price ?? 0), currency);
    const fraud = Number(d.fraudStatus);
    const success = String(d.paymentStatus ?? '').toUpperCase() === 'SUCCESS';
    // fraudStatus: 1 approved, 0 in review, -1 rejected: only 1 releases the order.
    const state =
      success && fraud === 1 ? 'PAID' : fraud === -1 ? 'FAILED' : 'PENDING';
    const tx = d.itemTransactions?.[0]?.paymentTransactionId;
    return {
      state,
      paidMinor:
        state === 'PAID' ? toMinor(Number(d.paidPrice ?? 0), currency) : 0,
      requestedMinor,
      currency,
      reference: d.basketId ?? null,
      // Refunds are made against the basket item's transaction id.
      providerPaymentId: tx !== undefined ? String(tx) : (d.paymentId ?? null),
    };
  },

  async refund(ctx, i: RefundInput): Promise<RefundResult> {
    const r = await call<IyzicoReply & { paymentTransactionId?: string }>(
      ctx,
      '/payment/refund',
      {
        locale: 'en',
        conversationId: i.reference,
        paymentTransactionId: i.providerPaymentId,
        price: price(i.amountMinor, i.currency),
        currency: i.currency,
      },
    );
    return {
      providerRefundId: String(r.paymentTransactionId ?? i.providerPaymentId),
      state: 'DONE',
    };
  },

  // The browser's callback carries only `token`: a handle, not a result.
  verifyWebhook(_ctx, _headers, rawBody): VerifiedWebhook {
    let token: string | null = null;
    try {
      token = new URLSearchParams(rawBody).get('token');
      if (!token)
        token = (JSON.parse(rawBody) as { token?: string }).token ?? null;
    } catch {
      token = null;
    }
    if (!token || !/^[A-Za-z0-9._-]{8,200}$/.test(token)) {
      throw new GatewayError('Callback names no checkout');
    }
    return { eventId: `iyzico:${randomUUID()}`, providerRef: token };
  },
};
