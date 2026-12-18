import { createHash } from 'crypto';
import {
  GatewayError,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type GatewayContext,
  type PaymentGatewayAdapter,
  type RefundInput,
  type RefundResult,
  type RemoteStatus,
  type TestOutcome,
  type VerifiedWebhook,
} from './adapter';
import { gatewayFetch } from './http';
import { fromMinor, toMinor } from '../money';
import { hmacHex, safeEqual } from './signature';

// Mercado Pago Checkout Pro (hosted page, Preferences API). Docs read 2026-12-10:
//   https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro-preferences/create-preference/post
//   https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro-preferences/search-payments/get
//   https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro-preferences/create-refund/post
//   https://www.mercadopago.com.br/developers/en/docs/your-integrations/notifications/webhooks
// Our GatewayPayment id travels as `external_reference`, and is also what we
// store as providerRef: payments are looked up by it, so a webhook (which names
// a Mercado Pago payment id) is mapped back to us via `resolveWebhookRef`.
const API = 'https://api.mercadopago.com';
const TOLERANCE_SECONDS = 15 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

const auth = (c: GatewayContext) => ({
  Authorization: `Bearer ${c.credentials.accessToken}`,
});

interface MpPayment {
  id: number | string;
  status: string;
  transaction_amount: number | string;
  currency_id: string;
  external_reference?: string | null;
}

const num = (v: number | string | undefined) => Number(v ?? 0);

export const mercadoPagoAdapter: PaymentGatewayAdapter = {
  key: 'mercadopago',
  name: 'Mercado Pago',
  docsUrl:
    'https://www.mercadopago.com.br/developers/en/docs/checkout-pro-preferences/create-payment-preference',
  integration: 'Checkout Pro hosted page (cards, Pix, boleto, wallet)',
  currencies: ['ARS', 'BRL', 'CLP', 'COP', 'MXN', 'PEN', 'UYU'],
  limitations: [
    'The customer chooses the method on Mercado Pago’s page (card, Pix, cash voucher, account money).',
    'Refunds go through the API for approved payments; the refund status is not re-checked automatically, so a timed-out refund stays in the review list.',
    'Test vs Live is decided by which credentials you paste (Mercado Pago’s Test/Production selector), not by the token prefix.',
    'The webhook signature layout follows the commonly documented scheme and was not checked against a live account.',
  ],
  fields: [
    {
      key: 'accessToken',
      label: 'Access token',
      secret: true,
      required: true,
      help: 'Your integrations → your application → Credentials. Copy the Test token for Test mode and the Production token for Live.',
      validate: (v) =>
        /^(APP_USR|TEST)-/.test(v)
          ? null
          : 'A Mercado Pago access token starts with APP_USR- or TEST-',
    },
    {
      key: 'webhookSecret',
      label: 'Webhook secret signature',
      secret: true,
      required: true,
      help: 'Your integrations → Webhooks → Configure notifications → reveal the secret. Subscribe to the "Payments" topic.',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${API}/users/me`, { headers: auth(ctx) });
      return { ok: true, message: 'Mercado Pago accepted the access token.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const body: Record<string, unknown> = {
      items: [
        {
          title: i.description.slice(0, 250),
          quantity: 1,
          currency_id: i.currency,
          unit_price: fromMinor(i.amountMinor, i.currency),
        },
      ],
      external_reference: i.reference,
      back_urls: {
        success: i.returnUrl,
        pending: i.returnUrl,
        failure: i.returnUrl,
      },
      expires: true,
      expiration_date_to: new Date(Date.now() + DAY_MS).toISOString(),
    };
    // auto_return and notification_url are rejected for non-HTTPS addresses.
    if (i.returnUrl.startsWith('https://')) body.auto_return = 'approved';
    if (i.notifyUrl.startsWith('https://')) body.notification_url = i.notifyUrl;
    const r = await gatewayFetch<{
      id: string;
      init_point?: string;
      sandbox_init_point?: string;
    }>(`${API}/checkout/preferences`, {
      method: 'POST',
      headers: {
        ...auth(ctx),
        'Content-Type': 'application/json',
        'X-Idempotency-Key': i.reference,
      },
      body: JSON.stringify(body),
    });
    const url =
      ctx.mode === 'TEST'
        ? (r.sandbox_init_point ?? r.init_point)
        : r.init_point;
    if (!r.id || !url) {
      throw new GatewayError('Mercado Pago returned no checkout URL');
    }
    return { providerRef: i.reference, checkoutUrl: url };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const q = new URLSearchParams({
      sort: 'date_created',
      criteria: 'desc',
      external_reference: providerRef,
      range: 'date_created',
      begin_date: 'NOW-30DAYS',
      end_date: 'NOW',
    });
    const r = await gatewayFetch<{ results?: MpPayment[] }>(
      `${API}/v1/payments/search?${q.toString()}`,
      { headers: auth(ctx) },
    );
    // Only payments carrying exactly our reference count.
    const list = (r.results ?? []).filter(
      (p) => p.external_reference === providerRef,
    );
    const approved = list.find((p) => p.status === 'approved');
    const shown = approved ?? list[0];
    if (!shown) {
      return {
        state: 'PENDING',
        paidMinor: 0,
        requestedMinor: 0,
        currency: '',
        reference: providerRef,
      };
    }
    const currency = (shown.currency_id ?? '').toUpperCase();
    const minor = toMinor(num(shown.transaction_amount), currency);
    // A rejected or cancelled attempt does not end the checkout: the customer
    // can retry on the same page, so only an approved payment changes state.
    const refunded = ['refunded', 'charged_back'].includes(shown.status);
    return {
      state: approved ? 'PAID' : refunded ? 'FAILED' : 'PENDING',
      paidMinor: approved ? minor : 0,
      requestedMinor: minor,
      currency,
      reference: shown.external_reference ?? null,
      providerPaymentId: String(shown.id),
    };
  },

  async refund(ctx, i: RefundInput): Promise<RefundResult> {
    const r = await gatewayFetch<{ id: number | string; status?: string }>(
      `${API}/v1/payments/${encodeURIComponent(i.providerPaymentId)}/refunds`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx),
          'Content-Type': 'application/json',
          // Same key on a retry returns the same refund, never a second one.
          'X-Idempotency-Key': `refund-${i.reference}`,
        },
        body: JSON.stringify({ amount: fromMinor(i.amountMinor, i.currency) }),
      },
    );
    return {
      providerRefundId: String(r.id),
      state: r.status === 'approved' ? 'DONE' : 'PENDING',
    };
  },

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    const secret = ctx.credentials.webhookSecret;
    const sig = headers['x-signature'];
    const requestId = headers['x-request-id'];
    if (!secret || !sig || !requestId) {
      throw new GatewayError('Missing webhook signature');
    }
    let ts = '';
    let v1 = '';
    for (const part of sig.split(',')) {
      const k = part.slice(0, part.indexOf('=')).trim();
      const v = part.slice(part.indexOf('=') + 1).trim();
      if (k === 'ts') ts = v;
      else if (k === 'v1') v1 = v;
    }
    const t = Number(ts);
    if (!t || !v1) throw new GatewayError('Malformed webhook signature');
    // The docs show both seconds and milliseconds.
    const seconds = t > 1e11 ? t / 1000 : t;
    if (Math.abs(Date.now() / 1000 - seconds) > TOLERANCE_SECONDS) {
      throw new GatewayError('Webhook timestamp outside the allowed window');
    }
    const body = JSON.parse(rawBody) as {
      type?: string;
      data?: { id?: string | number };
    };
    const rawId = body.data?.id;
    if (rawId === undefined || rawId === null) {
      throw new GatewayError('Webhook names no payment');
    }
    let dataId = String(rawId);
    if (/^[A-Za-z0-9]+$/.test(dataId)) dataId = dataId.toLowerCase();
    const expected = hmacHex(
      secret,
      `id:${dataId};request-id:${requestId};ts:${ts};`,
    );
    if (!safeEqual(v1, expected)) {
      throw new GatewayError('Webhook signature mismatch');
    }
    return {
      // Everything in the id is covered by the signature.
      eventId: createHash('sha256')
        .update(`${dataId}|${requestId}|${ts}`)
        .digest('hex'),
      // The event names a Mercado Pago payment, not our checkout:
      // `resolveWebhookRef` maps it.
      providerRef: null,
    };
  },

  async resolveWebhookRef(ctx, rawBody): Promise<string | null> {
    const body = JSON.parse(rawBody) as {
      type?: string;
      data?: { id?: string | number };
    };
    if (body.type !== 'payment' || body.data?.id === undefined) return null;
    const p = await gatewayFetch<MpPayment>(
      `${API}/v1/payments/${encodeURIComponent(String(body.data.id))}`,
      { headers: auth(ctx) },
    );
    return p.external_reference ?? null;
  },
};
