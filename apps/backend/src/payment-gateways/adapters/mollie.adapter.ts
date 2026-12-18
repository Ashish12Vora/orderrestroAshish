import { randomUUID } from 'crypto';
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

// Mollie Payments API (hosted checkout). Docs read 2026-12-10:
//   https://docs.mollie.com/reference/create-payment
//   https://docs.mollie.com/reference/get-payment
//   https://docs.mollie.com/reference/create-refund
//   https://docs.mollie.com/docs/webhooks
// Mollie's payment webhook is a form body `id=tr_...` with no signature and no
// status: Mollie's own guidance is to fetch the payment, and "fake calls to your
// webhook will never result in orders being processed without being actually
// paid". That is exactly this system's rule (a webhook only names the payment;
// the outcome is a server-side lookup), so the webhook is accepted as a hint.
const API = 'https://api.mollie.com/v2';

const auth = (apiKey: string | undefined) => ({
  Authorization: `Bearer ${apiKey ?? ''}`,
});

interface MolliePayment {
  id: string;
  status: string;
  amount: { currency: string; value: string };
  metadata?: { gatewayPaymentId?: string } | null;
  _links?: { checkout?: { href?: string } | null };
}

const value = (minor: number, currency: string) =>
  fromMinor(minor, currency).toFixed(2);

export const mollieAdapter: PaymentGatewayAdapter = {
  key: 'mollie',
  name: 'Mollie',
  docsUrl: 'https://docs.mollie.com/reference/create-payment',
  integration:
    'Mollie hosted checkout (iDEAL, cards, Bancontact, SEPA and more)',
  // Two-decimal currencies only: Mollie's docs show two-decimal examples and do
  // not state how zero-decimal currencies such as JPY must be formatted.
  currencies: [
    'EUR',
    'GBP',
    'CHF',
    'USD',
    'CAD',
    'AUD',
    'SEK',
    'NOK',
    'DKK',
    'PLN',
    'CZK',
  ],
  limitations: [
    'The customer picks the method on Mollie’s page; which methods appear depends on your Mollie profile.',
    'Mollie’s payment webhook is unsigned by design: it only names the payment and OrderRestro always re-reads the payment from Mollie before settling anything.',
    'Refunds go through the API; a refund whose result is unknown stays in the review list (refund status is not re-checked automatically).',
    'Zero-decimal currencies (e.g. JPY) are not offered.',
  ],
  fields: [
    {
      key: 'apiKey',
      label: 'API key',
      secret: true,
      required: true,
      help: 'Mollie Dashboard → Developers → API keys. Use the test_ key for Test mode and the live_ key for Live.',
      validate: (v, mode) => {
        const want = mode === 'TEST' ? 'test_' : 'live_';
        return v.startsWith(want) && v.length > 10
          ? null
          : `A ${mode === 'TEST' ? 'test' : 'live'}-mode key starts with ${want}`;
      },
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${API}/payments?limit=1`, {
        headers: auth(ctx.credentials.apiKey),
      });
      return { ok: true, message: 'Mollie accepted the API key.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const body: Record<string, unknown> = {
      amount: { currency: i.currency, value: value(i.amountMinor, i.currency) },
      description: i.description.slice(0, 255),
      redirectUrl: i.returnUrl,
      metadata: { gatewayPaymentId: i.reference },
    };
    // Mollie cannot call back a non-public address; the return page and polling still confirm.
    if (i.notifyUrl.startsWith('https://')) body.webhookUrl = i.notifyUrl;
    const r = await gatewayFetch<MolliePayment>(`${API}/payments`, {
      method: 'POST',
      headers: {
        ...auth(ctx.credentials.apiKey),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const url = r._links?.checkout?.href;
    if (!r.id || !url)
      throw new GatewayError('Mollie returned no checkout URL');
    return { providerRef: r.id, checkoutUrl: url };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const p = await gatewayFetch<MolliePayment>(
      `${API}/payments/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx.credentials.apiKey) },
    );
    const currency = (p.amount?.currency ?? '').toUpperCase();
    const minor = toMinor(Number(p.amount?.value ?? 0), currency);
    const state =
      p.status === 'paid'
        ? 'PAID'
        : p.status === 'expired'
          ? 'EXPIRED'
          : p.status === 'failed' || p.status === 'canceled'
            ? 'FAILED'
            : 'PENDING'; // open, pending, authorized
    return {
      state,
      paidMinor: state === 'PAID' ? minor : 0,
      requestedMinor: minor,
      currency,
      reference: p.metadata?.gatewayPaymentId ?? null,
      providerPaymentId: p.id,
    };
  },

  async refund(ctx, i: RefundInput): Promise<RefundResult> {
    const r = await gatewayFetch<{ id: string; status: string }>(
      `${API}/payments/${encodeURIComponent(i.providerPaymentId)}/refunds`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx.credentials.apiKey),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: {
            currency: i.currency,
            value: value(i.amountMinor, i.currency),
          },
          metadata: { gatewayRefundId: i.reference },
        }),
      },
    );
    if (r.status === 'failed' || r.status === 'canceled') {
      throw new GatewayError(
        `Mollie could not refund this payment (${r.status})`,
        400,
      );
    }
    return {
      providerRefundId: r.id,
      state: r.status === 'refunded' ? 'DONE' : 'PENDING',
    };
  },

  // Unsigned by Mollie's design: this only extracts the payment id. The service
  // then asks Mollie for the real state, so a forged call can at most trigger a
  // harmless lookup of one of our own payments.
  verifyWebhook(_ctx, _headers, rawBody): VerifiedWebhook {
    const id = new URLSearchParams(rawBody).get('id');
    if (!id || !/^tr_[A-Za-z0-9]+$/.test(id)) {
      throw new GatewayError('Webhook names no payment');
    }
    return {
      // Never deduplicated: a later "paid" delivery for the same payment id must still be looked at.
      eventId: `mollie:${id}:${randomUUID()}`,
      providerRef: id,
    };
  },
};
