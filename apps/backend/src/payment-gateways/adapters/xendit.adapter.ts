import { createHash } from 'crypto';
import {
  GatewayError,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type PaymentGatewayAdapter,
  type RemoteStatus,
  type TestOutcome,
  type VerifiedWebhook,
} from './adapter';
import { basicAuth, gatewayFetch } from './http';
import { safeEqual } from './signature';

// Xendit Payment Sessions (hosted checkout, mode PAYMENT_LINK). Docs read 2026-12-12:
//   https://docs.xendit.co/apidocs/create-session.md
//   https://docs.xendit.co/apidocs/get-session.md
//   https://docs.xendit.co/docs/handling-webhooks.md
//   https://docs.xendit.co/apidocs/webhook-notification-sent-defined-webhook-url-updates-payment-session.md
// Our GatewayPayment id is the session `reference_id`. A webhook carries the
// dashboard's static `x-callback-token`, which proves the sender; it never
// decides the outcome: the session is always re-read (status COMPLETED).
const API = 'https://api.xendit.co';

const auth = (key: string | undefined) => ({
  Authorization: basicAuth(key ?? '', ''),
});

interface XenditSession {
  payment_session_id?: string;
  reference_id?: string;
  status?: string;
  amount?: number;
  currency?: string;
  payment_link_url?: string | null;
  payment_id?: string | null;
}

export const xenditAdapter: PaymentGatewayAdapter = {
  key: 'xendit',
  name: 'Xendit',
  docsUrl: 'https://docs.xendit.co/apidocs/create-session',
  integration:
    'Xendit Payment Sessions hosted checkout (QRIS, e-wallets, virtual accounts, cards)',
  currencies: ['IDR'],
  limitations: [
    'Indonesian rupiah only, whole rupiah amounts only.',
    'Xendit sends webhooks to URLs set once on its dashboard (Settings → Developers → Webhooks, Payment Session events). Until set, payments are still confirmed when the customer returns to the bill page or the bill is checked.',
    'The webhook is authenticated with your dashboard callback token; the paid state is always read back from Xendit.',
    'Refunds are made in the Xendit dashboard.',
    'Not run against a Xendit account: test with a test-mode key before taking live payments.',
  ],
  fields: [
    {
      key: 'secretKey',
      label: 'Secret API key',
      secret: true,
      required: true,
      help: 'Xendit dashboard → Settings → API keys (Money-in write permission). Test keys start xnd_development_, live keys xnd_production_.',
      validate: (v, mode) => {
        const want = mode === 'TEST' ? 'xnd_development_' : 'xnd_production_';
        return v.startsWith(want)
          ? null
          : `A ${mode === 'TEST' ? 'test' : 'live'}-mode secret key starts with ${want}`;
      },
    },
    {
      key: 'webhookToken',
      label: 'Webhook verification token',
      secret: true,
      required: true,
      help: 'Xendit dashboard → Settings → Developers → Webhooks → Verification token. Sent as the x-callback-token header.',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${API}/sessions/ps-orderrestro-connection-test`, {
        headers: auth(ctx.credentials.secretKey),
      });
      return { ok: true, message: 'Xendit accepted the secret key.' };
    } catch (e) {
      const err = e as GatewayError;
      // An unknown session id is a 404 / 400 only after the key was accepted.
      if (err.status === 404 || err.status === 400) {
        return { ok: true, message: 'Xendit accepted the secret key.' };
      }
      return { ok: false, message: err.message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    if (i.amountMinor % 100 !== 0) {
      throw new GatewayError(
        'Xendit takes whole rupiah only: round the bill to a whole amount',
      );
    }
    const r = await gatewayFetch<XenditSession>(`${API}/sessions`, {
      method: 'POST',
      headers: {
        ...auth(ctx.credentials.secretKey),
        'Content-Type': 'application/json',
        'idempotency-key': i.reference,
      },
      body: JSON.stringify({
        reference_id: i.reference,
        session_type: 'PAY',
        mode: 'PAYMENT_LINK',
        amount: i.amountMinor / 100,
        currency: 'IDR',
        country: 'ID',
        description: i.description.slice(0, 255),
        success_return_url: i.returnUrl,
        cancel_return_url: i.returnUrl,
      }),
    });
    if (!r.payment_session_id || !r.payment_link_url) {
      throw new GatewayError('Xendit returned no checkout page');
    }
    return {
      providerRef: r.payment_session_id,
      checkoutUrl: r.payment_link_url,
    };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const s = await gatewayFetch<XenditSession>(
      `${API}/sessions/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx.credentials.secretKey) },
    );
    const amount = Math.round((s.amount ?? 0) * 100);
    const paid = s.status === 'COMPLETED';
    return {
      state: paid
        ? 'PAID'
        : s.status === 'EXPIRED'
          ? 'EXPIRED'
          : s.status === 'CANCELED'
            ? 'FAILED'
            : 'PENDING',
      paidMinor: paid ? amount : 0,
      requestedMinor: amount,
      currency: (s.currency ?? 'IDR').toUpperCase(),
      reference: s.reference_id ?? null,
      providerPaymentId: s.payment_id ?? null,
    };
  },

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    const token = headers['x-callback-token'] ?? '';
    const want = ctx.credentials.webhookToken ?? '';
    if (!want || !safeEqual(token, want)) {
      throw new GatewayError('Webhook token does not match');
    }
    let id: unknown;
    try {
      id = (JSON.parse(rawBody) as { data?: { payment_session_id?: unknown } })
        .data?.payment_session_id;
    } catch {
      id = undefined;
    }
    return {
      eventId: `xendit:${createHash('sha256').update(rawBody, 'utf8').digest('hex')}`,
      providerRef: typeof id === 'string' ? id : null,
    };
  },
};
