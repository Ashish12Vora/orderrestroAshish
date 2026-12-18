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
import { fromMinor, toMinor } from '../money';

// YooKassa Payments API (redirect confirmation, one-stage capture). Docs read 2026-12-12:
//   https://yookassa.ru/developers/payment-acceptance/getting-started/quick-start
//   https://yookassa.ru/developers/using-api/webhooks
// Auth is HTTP Basic (shop id : secret key) and every create call carries an
// Idempotence-Key. Test and live shops use the same host; the credentials decide.
// YooKassa notifications are NOT signed: its docs tell merchants to confirm by
// re-reading the object (or by source IP). That is exactly this system's rule,
// so a notification is only a hint naming the payment id.
const API = 'https://api.yookassa.ru/v3';

const auth = (c: Record<string, string>) => ({
  Authorization: basicAuth(c.shopId ?? '', c.secretKey ?? ''),
});

interface YooPayment {
  id?: string;
  status?: string;
  paid?: boolean;
  amount?: { value?: string; currency?: string };
  confirmation?: { confirmation_url?: string };
  metadata?: { gatewayPaymentId?: string } | null;
}

export const yookassaAdapter: PaymentGatewayAdapter = {
  key: 'yookassa',
  name: 'YooKassa',
  docsUrl:
    'https://yookassa.ru/developers/payment-acceptance/getting-started/quick-start',
  integration:
    'YooKassa hosted payment page (bank cards, SBP, YooMoney, SberPay)',
  currencies: ['RUB'],
  limitations: [
    'Russian roubles only.',
    'Notifications are unsigned (YooKassa’s design); OrderRestro treats them as hints and always re-reads the payment before settling a bill. Add the notification URL under Integration → HTTP notifications in your YooKassa account.',
    'Refunds are made in the YooKassa dashboard.',
    'Not run against a YooKassa shop: test with a YooKassa test shop before taking live payments.',
    'Sanctions and local law may stop you or your bank from using Russian providers: this provider is off by default.',
  ],
  fields: [
    {
      key: 'shopId',
      label: 'Shop ID',
      secret: false,
      required: true,
      help: 'YooKassa account → Integration → Keys. A number.',
      validate: (v) =>
        /^\d{3,20}$/.test(v) ? null : 'The shop id is a number',
    },
    {
      key: 'secretKey',
      label: 'Secret key',
      secret: true,
      required: true,
      help: 'YooKassa account → Integration → Keys. Use a test shop’s key for Test mode.',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${API}/me`, { headers: auth(ctx.credentials) });
      return { ok: true, message: 'YooKassa accepted the shop id and key.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const r = await gatewayFetch<YooPayment>(`${API}/payments`, {
      method: 'POST',
      headers: {
        ...auth(ctx.credentials),
        'Content-Type': 'application/json',
        'Idempotence-Key': i.reference,
      },
      body: JSON.stringify({
        amount: {
          value: fromMinor(i.amountMinor, i.currency).toFixed(2),
          currency: i.currency,
        },
        capture: true,
        confirmation: { type: 'redirect', return_url: i.returnUrl },
        description: i.description.slice(0, 128),
        metadata: { gatewayPaymentId: i.reference },
      }),
    });
    const url = r.confirmation?.confirmation_url;
    if (!r.id || !url)
      throw new GatewayError('YooKassa returned no payment page');
    return { providerRef: r.id, checkoutUrl: url };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const p = await gatewayFetch<YooPayment>(
      `${API}/payments/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx.credentials) },
    );
    const currency = (p.amount?.currency ?? '').toUpperCase();
    const amount = toMinor(
      Number.parseFloat(p.amount?.value ?? '0'),
      currency || 'RUB',
    );
    const paid = p.status === 'succeeded' && p.paid === true;
    return {
      // waiting_for_capture means the money is only held, not taken.
      state: paid ? 'PAID' : p.status === 'canceled' ? 'FAILED' : 'PENDING',
      paidMinor: paid ? amount : 0,
      requestedMinor: amount,
      currency,
      reference: p.metadata?.gatewayPaymentId ?? null,
      providerPaymentId: p.id ?? null,
    };
  },

  verifyWebhook(_ctx, _headers, rawBody): VerifiedWebhook {
    let id: unknown;
    try {
      id = (JSON.parse(rawBody) as { object?: { id?: unknown } }).object?.id;
    } catch {
      id = undefined;
    }
    if (typeof id !== 'string' || !/^[0-9a-f-]{20,64}$/i.test(id)) {
      throw new GatewayError('Notification names no payment');
    }
    return { eventId: `yookassa:${id}:${randomUUID()}`, providerRef: id };
  },
};
