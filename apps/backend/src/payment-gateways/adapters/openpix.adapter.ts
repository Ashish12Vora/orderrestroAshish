import { createHash, createHmac } from 'crypto';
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
import { safeEqual } from './signature';

// OpenPix / Woovi: Pix charges (Brazil, BRL). Docs read 2026-12-10:
//   https://developers.openpix.com.br/api
//   https://developers.openpix.com.br/docs/webhook/seguranca/webhook-hmac
//   https://developers.openpix.com.br/docs/test-environment
// The charge's `paymentLinkUrl` is OpenPix's own page showing the Pix QR code
// and copy-and-paste code, so the cashier's "Pay online" QR leads straight to it.
const PROD = 'https://api.openpix.com.br';
const SANDBOX = 'https://api.woovi-sandbox.com';
const EXPIRES_IN_SECONDS = 24 * 60 * 60;

const base = (mode: 'TEST' | 'LIVE') => (mode === 'TEST' ? SANDBOX : PROD);
// The AppID is sent raw in Authorization, with no "Bearer" prefix.
const auth = (appId: string | undefined) => ({ Authorization: appId ?? '' });

interface Charge {
  status?: string;
  value?: number;
  correlationID?: string;
  transactionID?: string;
  paymentLinkUrl?: string;
  paymentMethods?: { pix?: { transactionID?: string } };
}
const unwrap = (r: { charge?: Charge } & Charge): Charge => r.charge ?? r;

export const openPixAdapter: PaymentGatewayAdapter = {
  key: 'openpix',
  name: 'OpenPix (Woovi)',
  docsUrl: 'https://developers.openpix.com.br/docs/apis/api-getting-started',
  integration: 'Pix charge with QR code and copy-and-paste code',
  currencies: ['BRL'],
  limitations: [
    'Pix only, in Brazilian reais.',
    'Refunds are made in the Woovi dashboard; OrderRestro cannot send them yet.',
    'Test mode uses the separate Woovi sandbox (register at app.openpix-sandbox.com); production credentials do not work there.',
    'The paid amount is read from the charge value; Pix dynamic charges cannot be partly paid.',
  ],
  fields: [
    {
      key: 'appId',
      label: 'AppID',
      secret: true,
      required: true,
      help: 'Admin → API/Plugins → New API/Plugin → type API. Use a sandbox AppID for Test and a production AppID for Live.',
    },
    {
      key: 'webhookSecret',
      label: 'Webhook secret key',
      secret: true,
      required: true,
      help: 'Admin → API/Plugins → Webhooks. Create a webhook for the "Charge completed" and "Charge expired" events pointing at the URL shown here, then copy its secret key.',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      await gatewayFetch(`${base(ctx.mode)}/api/v1/charge`, {
        headers: auth(ctx.credentials.appId),
      });
      return { ok: true, message: 'OpenPix accepted the AppID.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(
    ctx,
    i: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    const r = await gatewayFetch<{ charge?: Charge } & Charge>(
      // Same correlationID returns the same charge, never a second one.
      `${base(ctx.mode)}/api/v1/charge?return_existing=true`,
      {
        method: 'POST',
        headers: {
          ...auth(ctx.credentials.appId),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          correlationID: i.reference,
          value: i.amountMinor, // cents
          comment: i.description.slice(0, 140),
          expiresIn: EXPIRES_IN_SECONDS,
        }),
      },
    );
    const c = unwrap(r);
    if (!c.paymentLinkUrl) {
      throw new GatewayError('OpenPix returned no payment page');
    }
    return {
      providerRef: c.correlationID ?? i.reference,
      checkoutUrl: c.paymentLinkUrl,
    };
  },

  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    const r = await gatewayFetch<{ charge?: Charge } & Charge>(
      `${base(ctx.mode)}/api/v1/charge/${encodeURIComponent(providerRef)}`,
      { headers: auth(ctx.credentials.appId) },
    );
    const c = unwrap(r);
    const value = Number(c.value ?? 0);
    const state =
      c.status === 'COMPLETED'
        ? 'PAID'
        : c.status === 'EXPIRED'
          ? 'EXPIRED'
          : 'PENDING';
    return {
      state,
      paidMinor: state === 'PAID' ? value : 0,
      requestedMinor: value,
      currency: 'BRL',
      reference: c.correlationID ?? null,
      providerPaymentId:
        c.paymentMethods?.pix?.transactionID ?? c.transactionID ?? null,
    };
  },

  verifyWebhook(ctx, headers, rawBody): VerifiedWebhook {
    const secret = ctx.credentials.webhookSecret;
    const sig = headers['x-openpix-signature'];
    if (!secret || !sig) throw new GatewayError('Missing webhook signature');
    // HMAC-SHA1 over the raw body, base64 (OpenPix's documented scheme).
    const expected = createHmac('sha1', secret)
      .update(rawBody, 'utf8')
      .digest('base64');
    if (!safeEqual(sig.trim(), expected)) {
      throw new GatewayError('Webhook signature mismatch');
    }
    const ev = JSON.parse(rawBody) as {
      event?: string;
      charge?: { correlationID?: string };
    };
    const about = [
      'OPENPIX:CHARGE_COMPLETED',
      'OPENPIX:CHARGE_EXPIRED',
      'OPENPIX:CHARGE_COMPLETED_NOT_SAME_CUSTOMER_PAYER',
    ].includes(ev.event ?? '');
    return {
      eventId: createHash('sha256').update(rawBody).digest('hex'),
      providerRef: about ? (ev.charge?.correlationID ?? null) : null,
    };
  },
};
