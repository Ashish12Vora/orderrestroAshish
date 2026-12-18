import { randomUUID } from 'crypto';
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

// Moyasar Invoices API (hosted payment page: mada, cards, Apple Pay, STC Pay).
// Docs read 2026-12-10:
//   https://docs.moyasar.com/api/invoices/01-create-invoice
//   https://docs.moyasar.com/api/invoices/04-show-invoice
//   https://docs.moyasar.com/api/authentication
// The invoice's `callback_url` receives a server-to-server POST of the invoice
// object when it is paid. Its authenticity scheme is not documented on any page
// that could be read, so it is used strictly as a hint: only the invoice id is
// taken from it, and the outcome always comes from the authenticated lookup.
const API = 'https://api.moyasar.com/v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const auth = (key: string | undefined) => ({
  Authorization: basicAuth(key ?? '', ''),
});

interface MoyasarInvoice {
  id: string;
  status: string;
  amount: number;
  currency: string;
  url?: string;
  payments?: { id: string; status: string; amount: number }[];
}

export const moyasarAdapter: PaymentGatewayAdapter = {
  key: 'moyasar',
  name: 'Moyasar',
  docsUrl: 'https://docs.moyasar.com/api/invoices/01-create-invoice',
  integration: 'Moyasar hosted invoice page (mada, cards, Apple Pay, STC Pay)',
  currencies: ['SAR'],
  limitations: [
    'Saudi riyal only.',
    'A paid invoice settles the bill only after OrderRestro re-reads it from Moyasar; the callback is treated as a hint.',
    'Refunds are made in the Moyasar dashboard: the refund amount unit was not confirmed in the docs, so OrderRestro does not send them.',
    'Your live secret key only works from the addresses on your Moyasar "Allowed IPs" list: add this server’s public IP before going Live.',
  ],
  fields: [
    {
      key: 'secretKey',
      label: 'Secret API key',
      secret: true,
      required: true,
      help: 'Moyasar Dashboard → Settings → API keys. Use sk_test_ for Test and sk_live_ for Live. Never the publishable (pk_) key.',
      validate: (v, mode) => {
        const want = mode === 'TEST' ? 'sk_test_' : 'sk_live_';
        return v.startsWith(want)
          ? null
          : `A ${mode === 'TEST' ? 'test' : 'live'}-mode secret key starts with ${want}`;
      },
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${API}/invoices`, {
        headers: auth(ctx.credentials.secretKey),
      });
      return { ok: true, message: 'Moyasar accepted the secret key.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const r = await gatewayFetch<MoyasarInvoice>(`${API}/invoices`, {
      method: 'POST',
      headers: {
        ...auth(ctx.credentials.secretKey),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: i.amountMinor, // halalas, minimum 100
        currency: i.currency,
        description: i.description.slice(0, 255),
        success_url: i.returnUrl,
        back_url: i.returnUrl,
        ...(i.notifyUrl.startsWith('https://')
          ? { callback_url: i.notifyUrl }
          : {}),
      }),
    });
    if (!r.id || !r.url)
      throw new GatewayError('Moyasar returned no payment page');
    return { providerRef: r.id, checkoutUrl: r.url };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const inv = await gatewayFetch<MoyasarInvoice>(
      `${API}/invoices/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx.credentials.secretKey) },
    );
    // Only a payment that is actually paid or captured counts, never `authorized`.
    const paidPayment = (inv.payments ?? []).find(
      (p) => p.status === 'paid' || p.status === 'captured',
    );
    const paid = inv.status === 'paid' && !!paidPayment;
    const state = paid
      ? 'PAID'
      : inv.status === 'expired'
        ? 'EXPIRED'
        : ['canceled', 'voided', 'refunded'].includes(inv.status)
          ? 'FAILED'
          : 'PENDING'; // initiated, on_hold, and failed (the customer can retry on the same page)
    return {
      state,
      paidMinor: paid ? Number(paidPayment.amount) : 0,
      requestedMinor: Number(inv.amount),
      currency: (inv.currency ?? '').toUpperCase(),
      reference: null, // invoices carry no reference field we can set
      providerPaymentId: paidPayment?.id ?? null,
    };
  },

  verifyWebhook(_ctx, _headers, rawBody): VerifiedWebhook {
    let id: unknown;
    try {
      id = (JSON.parse(rawBody) as { id?: unknown }).id;
    } catch {
      id = undefined;
    }
    if (typeof id !== 'string' || !UUID.test(id)) {
      throw new GatewayError('Callback names no invoice');
    }
    return { eventId: `moyasar:${id}:${randomUUID()}`, providerRef: id };
  },
};
