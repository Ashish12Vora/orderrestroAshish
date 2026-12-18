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
import { hmacHex, safeEqual } from './signature';

// KOMOJU Hosted Page sessions. Docs read 2026-12-12:
//   https://docs.komoju.com/en/api-reference/2025-01-28/create-session.md   (POST /sessions)
//   https://docs.komoju.com/en/api-reference/2025-01-28/resources/sessions.md (GET /sessions/{id}, session_url)
//   https://docs.komoju.com/en/docs/introduction/webhooks.md  (X-Komoju-Signature)
// Auth is HTTP Basic: merchant API key as the username, empty password.
// A webhook's `X-Komoju-Signature` is HMAC-SHA256 (hex) of the raw body with the
// secret token set on the webhook; it only proves the sender. The outcome comes
// from re-reading the session (payment.status === 'captured').
const API = 'https://komoju.com/api/v1';

const auth = (key: string | undefined) => ({
  Authorization: basicAuth(key ?? '', ''),
});

interface KomojuPayment {
  id?: string;
  status?: string;
  amount?: number;
  currency?: string;
  external_order_num?: string | null;
}
interface KomojuSession {
  id?: string;
  session_url?: string;
  amount?: number;
  currency?: string;
  expired?: boolean;
  cancelled_at?: string | null;
  metadata?: { gatewayPaymentId?: string } | null;
  payment?: KomojuPayment | null;
}

export const komojuAdapter: PaymentGatewayAdapter = {
  key: 'komoju',
  name: 'KOMOJU',
  docsUrl:
    'https://docs.komoju.com/en/api-reference/2025-01-28/create-session.md',
  integration:
    'KOMOJU hosted checkout page (cards, konbini, bank transfer, PayPay and more)',
  currencies: ['JPY'],
  limitations: [
    'Japanese yen only.',
    'Konbini and bank-transfer payments are confirmed only when the customer has really paid, which can take hours or days; until then the bill stays pending.',
    'KOMOJU delivers webhooks to URLs set on its dashboard (Manage → Webhooks). Until set, payments are still confirmed when the customer returns to the bill page or the bill is checked.',
    'Webhooks are verified with your secret token; the paid state is always read back from KOMOJU.',
    'Refunds are made in the KOMOJU dashboard.',
    'Not run against a KOMOJU account: test with a Test-mode key before taking live payments.',
  ],
  fields: [
    {
      key: 'secretKey',
      label: 'Secret API key',
      secret: true,
      required: true,
      help: 'KOMOJU dashboard → Settings → Your ID and API Keys. Use the Test-mode secret key for Test and the Live-mode key for Live. Never the publishable key.',
    },
    {
      key: 'webhookSecret',
      label: 'Webhook secret token',
      secret: true,
      required: true,
      help: 'The secret token you enter when creating the webhook under Manage → Webhooks.',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${API}/payment_methods`, {
        headers: auth(ctx.credentials.secretKey),
      });
      return { ok: true, message: 'KOMOJU accepted the secret key.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const r = await gatewayFetch<KomojuSession>(`${API}/sessions`, {
      method: 'POST',
      headers: {
        ...auth(ctx.credentials.secretKey),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'payment',
        amount: i.amountMinor,
        currency: i.currency,
        return_url: i.returnUrl,
        expires_in_seconds: 86400,
        metadata: { gatewayPaymentId: i.reference },
        payment_data: {
          capture: 'auto',
          external_order_num: i.reference.slice(0, 64),
        },
        ...(i.customer?.email ? { email: i.customer.email } : {}),
      }),
    });
    if (!r.id || !r.session_url) {
      throw new GatewayError('KOMOJU returned no checkout page');
    }
    return { providerRef: r.id, checkoutUrl: r.session_url };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const s = await gatewayFetch<KomojuSession>(
      `${API}/sessions/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx.credentials.secretKey) },
    );
    const p = s.payment ?? null;
    // Only a captured payment is money received: `authorized` is konbini /
    // bank-transfer instructions issued, not yet paid.
    const paid = p?.status === 'captured';
    const gone =
      p?.status === 'cancelled' ||
      p?.status === 'failed' ||
      p?.status === 'expired' ||
      p?.status === 'refunded';
    const amount = Number(p?.amount ?? s.amount ?? 0);
    return {
      state: paid
        ? 'PAID'
        : gone || s.cancelled_at
          ? p?.status === 'expired'
            ? 'EXPIRED'
            : 'FAILED'
          : s.expired && !p
            ? 'EXPIRED'
            : 'PENDING',
      paidMinor: paid ? amount : 0,
      requestedMinor: Number(s.amount ?? amount),
      currency: (p?.currency ?? s.currency ?? '').toUpperCase(),
      reference: s.metadata?.gatewayPaymentId ?? p?.external_order_num ?? null,
      providerPaymentId: p?.id ?? null,
    };
  },

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    const given = (headers['x-komoju-signature'] ?? '').toLowerCase();
    const secret = ctx.credentials.webhookSecret ?? '';
    if (!secret || !given || !safeEqual(hmacHex(secret, rawBody), given)) {
      throw new GatewayError('Webhook signature does not match');
    }
    let session: unknown;
    try {
      session = (JSON.parse(rawBody) as { data?: { session?: unknown } }).data
        ?.session;
    } catch {
      session = undefined;
    }
    return {
      eventId: `komoju:${createHash('sha256').update(rawBody, 'utf8').digest('hex')}`,
      providerRef: typeof session === 'string' && session ? session : null,
    };
  },
};
