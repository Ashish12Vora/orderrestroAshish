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
import { gatewayFetch } from './http';
import {
  form,
  stripeAdapter,
  stripeAuth,
  verifyStripeEvent,
} from './stripe.adapter';

// Stripe Terminal, server-driven: the till asks Stripe to put a payment on a
// card reader that is already registered to the account; no app on the reader
// side and no SDK here. The customer taps or inserts a card on the reader.
//   https://docs.stripe.com/terminal/payments/collect-card-payment?terminal-sdk-platform=server-driven
//   https://docs.stripe.com/api/terminal/readers/process_payment_intent
const API = 'https://api.stripe.com';

interface Reader {
  id: string;
  status?: 'online' | 'offline' | null;
  action?: {
    status?: 'in_progress' | 'succeeded' | 'failed' | null;
    failure_message?: string | null;
    process_payment_intent?: { payment_intent?: string | { id: string } };
  } | null;
}

interface PaymentIntent {
  id: string;
  status: string;
  amount: number;
  amount_received?: number;
  currency: string;
  metadata?: Record<string, string>;
  last_payment_error?: { message?: string } | null;
}

const readerPath = (ctx: GatewayContext) =>
  `${API}/v1/terminal/readers/${encodeURIComponent(ctx.credentials.readerId)}`;

const formHeaders = (ctx: GatewayContext, idempotencyKey: string) => ({
  ...stripeAuth(ctx),
  'Content-Type': 'application/x-www-form-urlencoded',
  // A retry of the same attempt returns the same object, never a second one.
  'Idempotency-Key': idempotencyKey,
});

const intentOf = (a?: { payment_intent?: string | { id: string } }) =>
  typeof a?.payment_intent === 'string'
    ? a.payment_intent
    : a?.payment_intent?.id;

export const stripeTerminalAdapter: PaymentGatewayAdapter = {
  key: 'stripe-terminal',
  name: 'Stripe Terminal (card reader)',
  docsUrl:
    'https://docs.stripe.com/terminal/payments/collect-card-payment?terminal-sdk-platform=server-driven',
  integration: 'Card reader on the counter, driven from the till',
  pushTarget: 'reader',
  limitations: [
    'One reader per connection: add a second connection for a second reader.',
    'Register the reader in the Stripe Dashboard first (Terminal → Readers) and paste its id here.',
    'A payment the customer walks away from is cancelled on the reader itself (Cancel on its screen).',
    'Refunds go back to the original card through the Stripe API (Live payments only).',
  ],
  fields: [
    {
      key: 'secretKey',
      label: 'Secret or restricted API key',
      secret: true,
      required: true,
      help: 'Dashboard → Developers → API keys. A restricted key needs write access to PaymentIntents, Terminal Readers and Refunds.',
      validate: (v, mode) => {
        if (!/^(sk|rk)_(test|live)_/.test(v))
          return 'Use a Stripe secret or restricted key (starts with sk_ or rk_)';
        return v.includes(mode === 'TEST' ? '_test_' : '_live_')
          ? null
          : `This is not a ${mode === 'TEST' ? 'test' : 'live'}-mode key`;
      },
    },
    {
      key: 'readerId',
      label: 'Reader id',
      secret: false,
      required: true,
      help: 'Starts with tmr_. Dashboard → Terminal → Readers, or the simulated reader while testing.',
      validate: (v) =>
        /^tmr_[A-Za-z0-9]+$/.test(v) ? null : 'A reader id starts with tmr_',
    },
    {
      key: 'webhookSecret',
      label: 'Webhook signing secret (optional)',
      secret: true,
      required: false,
      help: 'Starts with whsec_. Not needed: the till checks the payment with Stripe every few seconds. With a webhook for payment_intent.succeeded and payment_intent.payment_failed the result appears sooner.',
      validate: (v) =>
        v.startsWith('whsec_') ? null : 'A signing secret starts with whsec_',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      const r = await gatewayFetch<Reader>(readerPath(ctx), {
        headers: stripeAuth(ctx),
      });
      return r.status === 'online'
        ? {
            ok: true,
            message: 'Stripe accepted the key and the reader is online.',
          }
        : {
            ok: false,
            message:
              'Stripe accepted the key, but the reader is offline. Switch it on and check its network.',
          };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const intent = await gatewayFetch<PaymentIntent>(
      `${API}/v1/payment_intents`,
      {
        method: 'POST',
        headers: formHeaders(ctx, `pi-${i.reference}`),
        body: form([
          ['amount', String(i.amountMinor)],
          ['currency', i.currency.toLowerCase()],
          ['payment_method_types[]', 'card_present'],
          ['capture_method', 'automatic'],
          ['description', i.description],
          ['metadata[gatewayPaymentId]', i.reference],
        ]),
      },
    );
    if (!intent.id) throw new GatewayError('Stripe returned no payment');
    try {
      await gatewayFetch<Reader>(`${readerPath(ctx)}/process_payment_intent`, {
        method: 'POST',
        headers: formHeaders(ctx, `process-${i.reference}`),
        body: form([['payment_intent', intent.id]]),
      });
    } catch (e) {
      // The reader never got the payment (offline, busy). Do not leave an
      // unreachable open payment behind; the cashier can simply try again.
      await gatewayFetch(`${API}/v1/payment_intents/${intent.id}/cancel`, {
        method: 'POST',
        headers: formHeaders(ctx, `cancel-${i.reference}`),
        body: '',
      }).catch(() => undefined);
      throw e;
    }
    return { providerRef: intent.id, checkoutUrl: null, type: 'push' };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const pi = await gatewayFetch<PaymentIntent>(
      `${API}/v1/payment_intents/${encodeURIComponent(providerRef)}`,
      { headers: stripeAuth(ctx) },
    );
    const base = {
      requestedMinor: pi.amount,
      currency: (pi.currency ?? '').toUpperCase(),
      reference: pi.metadata?.gatewayPaymentId ?? null,
      providerPaymentId: pi.id,
    };
    if (pi.status === 'succeeded')
      return {
        ...base,
        state: 'PAID',
        paidMinor: pi.amount_received ?? pi.amount,
      };
    if (pi.status === 'canceled')
      return { ...base, state: 'FAILED', paidMinor: 0 };
    // A declined card sends the payment back to "requires_payment_method" with the reason attached.
    if (pi.status === 'requires_payment_method' && pi.last_payment_error)
      return { ...base, state: 'FAILED', paidMinor: 0 };
    // The customer cancelled on the reader, or it timed out: the reader action
    // failed without the payment itself carrying an error.
    try {
      const reader = await gatewayFetch<Reader>(readerPath(ctx), {
        headers: stripeAuth(ctx),
      });
      if (
        reader.action?.status === 'failed' &&
        intentOf(reader.action.process_payment_intent) === pi.id
      )
        return { ...base, state: 'FAILED', paidMinor: 0 };
    } catch {
      /* the payment status above is the authority; keep waiting */
    }
    return { ...base, state: 'PENDING', paidMinor: 0 };
  },

  // Refunds are plain Stripe refunds against the PaymentIntent, same as Checkout.
  refund: (ctx, i) => stripeAdapter.refund!(ctx, i),
  fetchRefundStatus: (ctx, id) => stripeAdapter.fetchRefundStatus!(ctx, id),

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    // The webhook is optional here: the till polls. A webhook only names the
    // payment; the outcome always comes from fetchStatus.
    const ev = verifyStripeEvent(ctx, headers, rawBody);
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
