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

// Midtrans Snap (hosted payment page: GoPay, QRIS, virtual accounts, cards...).
// Docs read 2026-12-12:
//   https://docs.midtrans.com/docs/snap-snap-integration-guide   (POST /snap/v1/transactions, redirect_url)
//   https://docs.midtrans.com/docs/snap-advanced-feature         (callbacks.finish, expiry)
//   https://docs.midtrans.com/docs/get-status-api-requests       (GET /v2/{order_id}/status)
//   https://docs.midtrans.com/docs/transaction-status-cycle
//   https://docs.midtrans.com/docs/https-notification-webhooks   (signature_key)
// Our GatewayPayment id is sent as Midtrans' `order_id`, so the order id IS the
// provider reference. Midtrans has no per-request notification URL: the
// webhook is set once on the Midtrans dashboard (Settings → Configuration).
// Its body is signed: signature_key = SHA512(order_id + status_code +
// gross_amount + server key). The paid state is still always read back through
// the authenticated status call.
const HOSTS = {
  TEST: {
    app: 'https://app.sandbox.midtrans.com',
    api: 'https://api.sandbox.midtrans.com',
  },
  LIVE: { app: 'https://app.midtrans.com', api: 'https://api.midtrans.com' },
} as const;

const auth = (key: string | undefined) => ({
  Authorization: basicAuth(key ?? '', ''),
  Accept: 'application/json',
});

interface SnapResponse {
  token?: string;
  redirect_url?: string;
}

interface MidtransStatus {
  status_code?: string;
  transaction_status?: string;
  fraud_status?: string;
  gross_amount?: string;
  currency?: string;
  order_id?: string;
  transaction_id?: string;
}

/** "154600.00" -> 15460000 minor units (IDR is treated as 2-decimal here). */
const toMinorUnits = (v: string | undefined) =>
  Math.round(Number.parseFloat(v ?? '0') * 100) || 0;

export const midtransAdapter: PaymentGatewayAdapter = {
  key: 'midtrans',
  name: 'Midtrans',
  docsUrl: 'https://docs.midtrans.com/docs/snap-snap-integration-guide',
  integration:
    'Midtrans Snap hosted payment page (GoPay, QRIS, virtual accounts, cards)',
  currencies: ['IDR'],
  limitations: [
    'Indonesian rupiah only, whole rupiah amounts only.',
    'Midtrans takes one notification URL per account, set on its dashboard: Settings → Configuration → Payment Notification URL. Until it is set, payments are still confirmed when the customer returns to the bill page or the bill is checked.',
    'The notification is signed with your server key; the paid state is always read back from Midtrans before a bill is settled.',
    'Refunds are made in the Midtrans dashboard (not every payment method supports them).',
    'Not run against a Midtrans account: test with the sandbox before taking live payments.',
  ],
  fields: [
    {
      key: 'serverKey',
      label: 'Server key',
      secret: true,
      required: true,
      help: 'Midtrans dashboard → Settings → Access Keys. Sandbox keys start SB-Mid-server-, production keys start Mid-server-. Never the client key.',
      validate: (v, mode) => {
        const want = mode === 'TEST' ? 'SB-Mid-server-' : 'Mid-server-';
        return v.startsWith(want)
          ? null
          : `A ${mode === 'TEST' ? 'sandbox' : 'production'} server key starts with ${want}`;
      },
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      // A made-up order: a valid key gets "transaction not found", a bad key a 401.
      await gatewayFetch(
        `${HOSTS[ctx.mode].api}/v2/orderrestro-connection-test/status`,
        {
          headers: auth(ctx.credentials.serverKey),
        },
      );
      return { ok: true, message: 'Midtrans accepted the server key.' };
    } catch (e) {
      const err = e as GatewayError;
      // Midtrans answers an unknown order with HTTP 404 on some paths: the key was accepted.
      if (err.status === 404) {
        return { ok: true, message: 'Midtrans accepted the server key.' };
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
        'Midtrans takes whole rupiah only: round the bill to a whole amount',
      );
    }
    const r = await gatewayFetch<SnapResponse>(
      `${HOSTS[ctx.mode].app}/snap/v1/transactions`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx.credentials.serverKey),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: i.reference,
            gross_amount: i.amountMinor / 100,
          },
          item_details: [
            {
              id: 'bill',
              price: i.amountMinor / 100,
              quantity: 1,
              name: i.description.slice(0, 50) || 'Order',
            },
          ],
          callbacks: { finish: i.returnUrl },
          ...(i.customer?.name || i.customer?.email || i.customer?.phone
            ? {
                customer_details: {
                  first_name: i.customer?.name?.slice(0, 255),
                  email: i.customer?.email,
                  phone: i.customer?.phone,
                },
              }
            : {}),
        }),
      },
    );
    if (!r.redirect_url) {
      throw new GatewayError('Midtrans returned no payment page');
    }
    return { providerRef: i.reference, checkoutUrl: r.redirect_url };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    let s: MidtransStatus;
    try {
      s = await gatewayFetch<MidtransStatus>(
        `${HOSTS[ctx.mode].api}/v2/${encodeURIComponent(providerRef)}/status`,
        { headers: auth(ctx.credentials.serverKey) },
      );
    } catch (e) {
      // The order only exists at Midtrans once the customer picks a payment method.
      if ((e as GatewayError).status === 404) return notYetPaid();
      throw e;
    }
    // Midtrans also reports "not found" as HTTP 200 with status_code "404" in the body.
    if (s.status_code === '404') return notYetPaid();
    const amount = toMinorUnits(s.gross_amount);
    const t = s.transaction_status;
    const paid =
      t === 'settlement' ||
      (t === 'capture' &&
        s.fraud_status !== 'challenge' &&
        s.fraud_status !== 'deny') ||
      // After the money was received, later refund / chargeback states do not undo it here.
      t === 'refund' ||
      t === 'partial_refund' ||
      t === 'chargeback' ||
      t === 'partial_chargeback';
    const state = paid
      ? 'PAID'
      : t === 'expire'
        ? 'EXPIRED'
        : t === 'deny' || t === 'cancel' || t === 'failure'
          ? 'FAILED'
          : 'PENDING'; // pending, authorize, capture under fraud challenge
    return {
      state,
      paidMinor: paid ? amount : 0,
      requestedMinor: amount,
      currency: (s.currency ?? 'IDR').toUpperCase(),
      reference: s.order_id ?? null,
      providerPaymentId: s.transaction_id ?? null,
    };
  },

  verifyWebhook(ctx, _headers, rawBody): VerifiedWebhook {
    let b: MidtransStatus & { signature_key?: string };
    try {
      b = JSON.parse(rawBody) as typeof b;
    } catch {
      throw new GatewayError('Notification is not JSON');
    }
    const { order_id, status_code, gross_amount, signature_key } = b;
    if (
      typeof order_id !== 'string' ||
      typeof status_code !== 'string' ||
      typeof gross_amount !== 'string' ||
      typeof signature_key !== 'string'
    ) {
      throw new GatewayError('Notification is missing its signature fields');
    }
    const expected = createHash('sha512')
      .update(
        `${order_id}${status_code}${gross_amount}${ctx.credentials.serverKey ?? ''}`,
        'utf8',
      )
      .digest('hex');
    if (!safeEqual(expected, signature_key.toLowerCase())) {
      throw new GatewayError('Notification signature does not match');
    }
    const bodyHash = createHash('sha256').update(rawBody, 'utf8').digest('hex');
    return { eventId: `midtrans:${bodyHash}`, providerRef: order_id };
  },
};

function notYetPaid(): RemoteStatus {
  return {
    state: 'PENDING',
    paidMinor: 0,
    requestedMinor: 0,
    currency: 'IDR',
    reference: null,
    providerPaymentId: null,
  };
}
