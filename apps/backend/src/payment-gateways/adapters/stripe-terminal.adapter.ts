import { createHash } from 'crypto';
import {
  GatewayError,
  type ClientSecretResult,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type GatewayContext,
  type PaymentGatewayAdapter,
  type RefundInput,
  type RefundRemoteStatus,
  type RefundResult,
  type RemoteStatus,
  type TestOutcome,
  type VerifiedWebhook,
} from './adapter';
import { gatewayFetch } from './http';
import { hmacHex, safeEqual } from './signature';

// Stripe Terminal (in-person card-present payments on a physical reader).
// Docs:
//   https://docs.stripe.com/api/terminal/connection_tokens  (POST /v1/terminal/connection_tokens)
//   https://docs.stripe.com/api/payment_intents/create (card_present PI)
//   https://docs.stripe.com/terminal/payments/connect-reader
// The server creates the PaymentIntent; the browser POS connects the reader
// with a one-time connection token and processes the payment on the device.
// Settlement is proven ONLY by fetchStatus / signed webhooks, exactly like the
// hosted-checkout adapter.
const API = 'https://api.stripe.com';
const TOLERANCE_SECONDS = 300;

const form = (pairs: [string, string][]) =>
  pairs
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

const auth = (c: GatewayContext) => ({
  Authorization: `Bearer ${c.credentials.secretKey ?? ''}`,
});

const keyPrefix =
  (kind: string) =>
  (v: string, mode: 'TEST' | 'LIVE'): string | null => {
    const want = mode === 'TEST' ? '_test_' : '_live_';
    if (!/^(sk|rk)_(test|live)_/.test(v) && kind === 'secret') {
      return 'Use a Stripe secret or restricted key (starts with sk_ or rk_)';
    }
    return kind === 'secret' && !v.includes(want)
      ? `This is not a ${mode === 'TEST' ? 'test' : 'live'}-mode key`
      : null;
  };

interface StripePaymentIntent {
  id: string;
  status: string;
  amount: number | null;
  amount_received: number | null;
  currency: string | null;
  /** One-time key the POS browser SDK needs to collect on the reader. */
  client_secret?: string | null;
  metadata?: Record<string, string> | null;
}

/** One-time browser token for attaching a reader, only card-present adapters hand these out. */
export interface ConnectionToken {
  secret: string;
}

export const stripeTerminalAdapter: PaymentGatewayAdapter = {
  key: 'stripe-terminal',
  name: 'Stripe Terminal',
  hostedCheckout: false,
  docsUrl: 'https://docs.stripe.com/terminal',
  integration: 'In-person card-present payment on a Stripe reader',
  limitations: [
    'Needs a physical Stripe reader connected from the POS browser; card data is tokenized inside the reader, so nothing here ever sees card numbers.',
    'The guest pays on the reader, not through a link: there is no checkout URL, the POS polls the PaymentIntent until it succeeds.',
    'Refunds go back to the original card through the Stripe API (Live payments only).',
  ],
  fields: [
    {
      key: 'secretKey',
      label: 'Secret or restricted API key',
      secret: true,
      required: true,
      help: 'Dashboard → Developers → API keys. A restricted key needs write access to Terminal connection tokens and PaymentIntents.',
      validate: keyPrefix('secret'),
    },
    {
      key: 'webhookSecret',
      label: 'Webhook signing secret',
      secret: true,
      required: true,
      help: 'Starts with whsec_. Create a webhook endpoint for payment_intent.succeeded, payment_intent.payment_failed, payment_intent.amount_capturable_updated, payment_intent.canceled and payment_intent.processing.',
      validate: (v) =>
        v.startsWith('whsec_') ? null : 'A signing secret starts with whsec_',
    },
  ],

  /**
   * One-time token so the POS browser can attach the reader to this account
   * without ever holding the secret key.
   */
  async cardPresentConnectionToken(ctx): Promise<ConnectionToken> {
    // Endpoint verified against https://docs.stripe.com/api/terminal/connection_tokens
    const r = await gatewayFetch<{ secret: string }>(
      `${API}/v1/terminal/connection_tokens`,
      { method: 'POST', headers: auth(ctx) },
    );
    if (!r.secret)
      throw new GatewayError('Stripe returned no connection token');
    return { secret: r.secret };
  },

  /**
   * Key for a payment that already exists at the provider: a reused attempt
   * whose create response the caller never saw (POS reload mid-flow).
   */
  async cardPresentClientSecret(ctx, providerRef): Promise<ClientSecretResult> {
    const pi = await gatewayFetch<StripePaymentIntent>(
      `${API}/v1/payment_intents/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx) },
    );
    if (!pi.client_secret)
      throw new GatewayError(
        'Stripe returned no client secret for this payment',
      );
    return { clientSecret: pi.client_secret };
  },

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${API}/v1/payment_intents?limit=1`, {
        headers: auth(ctx),
      });
      return { ok: true, message: 'Stripe accepted the API key.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  /**
   * Creates the card-present PaymentIntent the reader will collect against.
   * `checkoutUrl` stays null: nothing for a guest to open, the POS waits on
   * `fetchStatus` (and the webhook) instead.
   */
  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const body = form([
      ['amount', String(i.amountMinor)],
      ['currency', i.currency.toLowerCase()],
      // Param name verified against the current PI-create docs
      // (Stripe-Version 2026-11-18.endive) and the Terminal collect guide.
      ['allowed_payment_method_types[]', 'card_present'],
      ['capture_method', 'automatic'],
      ['description', i.description],
      ['metadata[gatewayPaymentId]', i.reference],
    ]);
    const r = await gatewayFetch<StripePaymentIntent>(
      `${API}/v1/payment_intents`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx),
          'Content-Type': 'application/x-www-form-urlencoded',
          // A retry of the same attempt returns the same intent, never a second one.
          'Idempotency-Key': i.reference,
        },
        body,
      },
    );
    if (!r.id) throw new GatewayError('Stripe returned no PaymentIntent id');
    return {
      providerRef: r.id,
      checkoutUrl: null,
      clientSecret: r.client_secret ?? undefined,
    };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const pi = await gatewayFetch<StripePaymentIntent>(
      `${API}/v1/payment_intents/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx) },
    );
    // capture_method=automatic captures right after collection, but the
    // outcome is proven by the money actually received, never by the status
    // word alone: a succeeded intent with nothing captured must not settle a
    // bill. `canceled` / back to no method means this attempt is dead.
    const paid = (pi.amount_received ?? 0) > 0;
    return {
      state:
        pi.status === 'succeeded' && paid
          ? 'PAID'
          : ['canceled', 'requires_payment_method'].includes(pi.status)
            ? 'EXPIRED'
            : 'PENDING',
      paidMinor: paid ? (pi.amount_received ?? 0) : 0,
      requestedMinor: pi.amount ?? 0,
      currency: (pi.currency ?? '').toUpperCase(),
      reference: pi.metadata?.gatewayPaymentId ?? null,
      providerPaymentId: pi.id,
    };
  },

  async refund(ctx, i: RefundInput): Promise<RefundResult> {
    const r = await gatewayFetch<{ id: string; status: string }>(
      `${API}/v1/refunds`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx),
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `refund-${i.reference}`,
        },
        body: form([
          ['payment_intent', i.providerPaymentId],
          ['amount', String(i.amountMinor)],
          ['metadata[gatewayRefundId]', i.reference],
        ]),
      },
    );
    if (r.status === 'failed' || r.status === 'canceled') {
      throw new GatewayError(
        `Stripe could not refund this payment (${r.status})`,
        400,
      );
    }
    return {
      providerRefundId: r.id,
      state: r.status === 'succeeded' ? 'DONE' : 'PENDING',
    };
  },

  async fetchRefundStatus(ctx, providerRefundId): Promise<RefundRemoteStatus> {
    const r = await gatewayFetch<{ id: string; status: string }>(
      `${API}/v1/refunds/${encodeURIComponent(providerRefundId)}`,
      { headers: auth(ctx) },
    );
    return {
      providerRefundId: r.id,
      state:
        r.status === 'succeeded'
          ? 'DONE'
          : ['failed', 'canceled'].includes(r.status)
            ? 'FAILED'
            : 'PENDING',
    };
  },

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    const secret = ctx.credentials.webhookSecret;
    const header = headers['stripe-signature'];
    if (!secret || !header) throw new GatewayError('Missing webhook signature');
    let t = '';
    const v1: string[] = [];
    for (const part of header.split(',')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      const k = part.slice(0, i).trim();
      const v = part.slice(i + 1).trim();
      if (k === 't') t = v;
      else if (k === 'v1') v1.push(v); // v0 and any other scheme are ignored
    }
    const ts = Number(t);
    if (!ts || v1.length === 0)
      throw new GatewayError('Malformed webhook signature');
    if (Math.abs(Date.now() / 1000 - ts) > TOLERANCE_SECONDS) {
      throw new GatewayError('Webhook timestamp outside the allowed window');
    }
    const expected = hmacHex(secret, `${t}.${rawBody}`);
    if (!v1.some((sig) => safeEqual(sig, expected))) {
      throw new GatewayError('Webhook signature mismatch');
    }
    const ev = JSON.parse(rawBody) as {
      id?: string;
      type?: string;
      data?: { object?: { id?: string; object?: string } };
    };
    const obj = ev.data?.object;
    const about =
      ev.type?.startsWith('payment_intent.') &&
      obj?.object === 'payment_intent';
    return {
      eventId: ev.id ?? createHash('sha256').update(rawBody).digest('hex'),
      providerRef: about && obj?.id ? obj.id : null,
    };
  },
};
