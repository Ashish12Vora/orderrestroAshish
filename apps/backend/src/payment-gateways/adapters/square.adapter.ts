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
import { gatewayFetch } from './http';

// Square Checkout API payment links (Square-hosted checkout page). Docs read 2026-12-12:
//   https://developer.squareup.com/reference/square/checkout-api/create-payment-link
//   https://developer.squareup.com/docs/webhooks/step3validate
// The link is created for an Order that carries our GatewayPayment id as
// `reference_id`; the order id is the provider reference. Square signs webhooks
// with HMAC-SHA256 over the exact notification URL plus the body, but this
// system does not hold the public URL at verification time, so the webhook is
// used strictly as a hint (only an order id is taken from it) and the outcome
// always comes from the authenticated order lookup.
const VERSION = '2026-11-18';
const HOSTS = {
  TEST: 'https://connect.squareupsandbox.com',
  LIVE: 'https://connect.squareup.com',
} as const;

const headers = (token: string | undefined) => ({
  Authorization: `Bearer ${token ?? ''}`,
  'Square-Version': VERSION,
  'Content-Type': 'application/json',
});

interface Money {
  amount?: number;
  currency?: string;
}
interface SquareOrder {
  id?: string;
  reference_id?: string;
  state?: string;
  total_money?: Money;
  net_amount_due_money?: Money;
  tenders?: { id?: string; amount_money?: Money }[];
}

export const squareAdapter: PaymentGatewayAdapter = {
  key: 'square',
  name: 'Square',
  docsUrl:
    'https://developer.squareup.com/reference/square/checkout-api/create-payment-link',
  integration:
    'Square-hosted checkout payment link (cards, Apple Pay, Google Pay, Cash App Pay)',
  currencies: ['USD', 'CAD', 'AUD', 'GBP', 'JPY', 'EUR'],
  limitations: [
    'The currency must be the one your Square location sells in.',
    'Webhooks are treated as hints only: a bill is settled only after OrderRestro re-reads the order from Square.',
    'Refunds are made in the Square dashboard.',
    'Not run against a Square account: test with a Square sandbox access token before taking live payments.',
  ],
  fields: [
    {
      key: 'accessToken',
      label: 'Access token',
      secret: true,
      required: true,
      help: 'Square Developer Console → your application → Credentials. Use the Sandbox token for Test and the Production token for Live. Needs ORDERS_READ, ORDERS_WRITE and PAYMENTS_WRITE.',
    },
    {
      key: 'locationId',
      label: 'Location ID',
      secret: false,
      required: true,
      help: 'Square Developer Console → Locations. The location that takes this restaurant’s payments.',
      validate: (v) =>
        /^[A-Za-z0-9_-]{4,64}$/.test(v)
          ? null
          : 'Not a valid Square location id',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(
        `${HOSTS[ctx.mode]}/v2/locations/${encodeURIComponent(ctx.credentials.locationId ?? '')}`,
        { headers: headers(ctx.credentials.accessToken) },
      );
      return { ok: true, message: 'Square accepted the token and location.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const r = await gatewayFetch<{
      payment_link?: { order_id?: string; url?: string; long_url?: string };
    }>(`${HOSTS[ctx.mode]}/v2/online-checkout/payment-links`, {
      method: 'POST',
      headers: headers(ctx.credentials.accessToken),
      body: JSON.stringify({
        idempotency_key: i.reference,
        order: {
          location_id: ctx.credentials.locationId,
          reference_id: i.reference,
          line_items: [
            {
              name: i.description.slice(0, 500) || 'Order',
              quantity: '1',
              base_price_money: { amount: i.amountMinor, currency: i.currency },
            },
          ],
        },
        checkout_options: { redirect_url: i.returnUrl },
      }),
    });
    const link = r.payment_link;
    const url = link?.url ?? link?.long_url;
    if (!link?.order_id || !url) {
      throw new GatewayError('Square returned no checkout page');
    }
    return { providerRef: link.order_id, checkoutUrl: url };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const r = await gatewayFetch<{ order?: SquareOrder }>(
      `${HOSTS[ctx.mode]}/v2/orders/${encodeURIComponent(providerRef)}`,
      { headers: headers(ctx.credentials.accessToken) },
    );
    const o = r.order ?? {};
    const total = o.total_money?.amount ?? 0;
    const tendered = (o.tenders ?? []).reduce(
      (n, t) => n + (t.amount_money?.amount ?? 0),
      0,
    );
    // Paid only when Square closed the order AND nothing is still due.
    const paid =
      o.state === 'COMPLETED' &&
      (o.net_amount_due_money?.amount ?? 0) === 0 &&
      tendered >= total &&
      total > 0;
    return {
      state: paid ? 'PAID' : o.state === 'CANCELED' ? 'FAILED' : 'PENDING',
      paidMinor: paid ? total : 0,
      requestedMinor: total,
      currency: (o.total_money?.currency ?? '').toUpperCase(),
      reference: o.reference_id ?? null,
      providerPaymentId: o.tenders?.[0]?.id ?? null,
    };
  },

  verifyWebhook(_ctx, _headers, rawBody): VerifiedWebhook {
    let orderId: unknown;
    try {
      const obj = (
        JSON.parse(rawBody) as {
          data?: {
            object?: Record<string, { order_id?: unknown } | undefined>;
          };
        }
      ).data?.object;
      orderId =
        obj?.payment?.order_id ??
        obj?.order_updated?.order_id ??
        obj?.order_created?.order_id;
    } catch {
      orderId = undefined;
    }
    if (typeof orderId !== 'string' || !orderId) {
      throw new GatewayError('Notification names no order');
    }
    return {
      eventId: `square:${orderId}:${randomUUID()}`,
      providerRef: orderId,
    };
  },
};
