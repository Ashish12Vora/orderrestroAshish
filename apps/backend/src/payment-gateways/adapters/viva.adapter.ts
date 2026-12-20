import {
  GatewayError,
  type CreatePaymentResult,
  type GatewayContext,
  type PaymentGatewayAdapter,
  type RemoteStatus,
  type TestOutcome,
  type VerifiedWebhook,
} from './adapter';
import { gatewayFetch } from './http';

// Viva.com (formerly Viva Wallet) — DEMO/live terminals, OAuth2 credentials.
// Docs:
//   Registration:  https://developer.viva.com/getting-started/account-registration-sign-in/
//   OAuth2 token:  https://developer.viva.com/apis-for-payments/authentication/
//   App-to-app:    https://developer.viva.com/apis-for-point-of-sale/card-terminal-apps/android-app/sale/
//   Fiscalisation: https://developer.viva.com/viva-fiscalisation/
//
// Viva splits its services across three hosts per environment, and mixing
// them up is a silent failure: the web portal accepts TCP but never answers
// an API request, so the caller only sees a timeout.
//   accounts → OAuth2 token endpoint (/connect/token)
//   api      → payment + webhook APIs
//   portal   → Self Care web UI, and where webhook notifications are POSTed
// Demo accounts use a fixed 2FA code ('111111') — a portal login fact, not a
// secret. Verified against the live endpoints: /connect/token answers
// {"error":"invalid_client"} (HTTP 400) on the accounts host and times out on
// the portal host.
const accountsBase = (c: GatewayContext) =>
  c.mode === 'TEST'
    ? 'https://demo-accounts.vivapayments.com'
    : 'https://accounts.vivapayments.com';

const apiBase = (c: GatewayContext) =>
  c.mode === 'TEST'
    ? 'https://demo-api.vivapayments.com'
    : 'https://api.vivapayments.com';

const basicAuth = (ctx: GatewayContext) =>
  Buffer.from(
    `${ctx.credentials.clientId}:${ctx.credentials.clientSecret}`,
  ).toString('base64');

/**
 * App ID the Viva Terminal app echoes back and shows as the caller identity.
 * Not a secret from Viva — it is OUR app identifier the merchant registers in
 * the portal when enabling the terminal app integration. Overridable per
 * deploy via env, with the conventional 'com.example.myapp' shape.
 */
const VIVA_APP_ID =
  process.env.VIVA_TERMINAL_APP_ID || 'de.estiasipos.terminal';

/** Cache of bearer tokens per mode+credentials to avoid a token call per sale. */
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

async function vivaToken(ctx: GatewayContext): Promise<string> {
  const cacheKey = `${ctx.mode}:${ctx.credentials.clientId}:${ctx.credentials.clientSecret.length}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now() + 30_000) return hit.token;
  const t = (await gatewayFetch<{ access_token?: string; expires_in?: number }>(
    `${accountsBase(ctx)}/connect/token`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth(ctx)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    },
  )) as { access_token?: string; expires_in?: number } | null;
  if (!t?.access_token) {
    throw new GatewayError(
      'Viva-Token-Endpunkt hat kein access_token zurückgegeben.',
    );
  }
  tokenCache.set(cacheKey, {
    token: t.access_token,
    expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000,
  });
  return t.access_token;
}

/** ISO 4217 numeric → alpha. Viva transaction payloads use numeric codes. */
function iso4217NumericToAlpha(numeric: string): string {
  const table: Record<string, string> = {
    '978': 'EUR',
    '826': 'GBP',
    '840': 'USD',
    '756': 'CHF',
    '985': 'PLN',
    '949': 'TRY',
  };
  return table[numeric] ?? numeric;
}

/**
 * App-to-app sale deep link. The POS opens this URL on the same device; the
 * Viva Terminal app takes over, prints/collects, and returns via callback
 * `instoreapp://result?...` carrying the AADE fiscal fields.
 *
 * Documented request parameters (Viva App-to-app Sale request):
 *  - appId               our registered client app id
 *  - action              'sale' — REQUIRED; without it the terminal app
 *                        opens with no pending transaction (no amount)
 *  - amount              minor units (e.g. cents)
 *  - clientTransactionId our idempotent reference (echoed back in the
 *                        sales export's Merchant Reference)
 *  - customerTrns        short description shown on the receipt
 *  - callback            the URI the terminal app calls with the result
 *  - ISV_merchantId      the sub-merchant to switch to (ISV schema, 10 digits)
 */
export function buildSaleDeepLink(input: {
  merchantId: string;
  appId: string;
  amountMinor: number;
  clientTitle: string;
  customerTrns?: string;
  clientTrxRef: string;
}): string {
  const qs = new URLSearchParams({
    appId: input.appId,
    action: 'sale',
    amount: String(input.amountMinor),
    clientTransactionId: input.clientTrxRef,
    clientTitle: input.clientTitle,
    // The terminal app returns the sale result to this URI; the POS web
    // panel parses verbatim whatever arrives (parseSaleResult) and the
    // server never trusts it before it verifies against the transaction API.
    callback: 'estiasipos://viva-result',
    ISV_merchantId: input.merchantId,
  });
  if (input.customerTrns) {
    qs.set('customerTrns', input.customerTrns);
  }
  return `vivapayclient://pay/v1?${qs.toString()}`;
}

/** Parsed fields of the terminal app's `instoreapp://result` callback. */
export interface SaleResult {
  status: 'success' | 'failed';
  merchantTrxRef?: string | null;
  amount?: number | null;
  /** AADE transaction id (the TID printed on the terminal receipt). */
  aadeTransactionId?: string | null;
  /** AADE provider signature of the terminal receipt. */
  aadeProviderSignature?: string | null;
  providerRef?: string | null;
  errorCode?: string | null;
}

/**
 * Parse the callback URL query string returned by the terminal app.
 * Accepts both `instoreapp://result?...` and any URL the app returns;
 * reads only the documented parameters and tolerates case differences.
 */
export function parseSaleResult(callbackUrl: string): SaleResult {
  let queryStr = callbackUrl;
  const qIdx = callbackUrl.indexOf('?');
  if (qIdx >= 0) {
    queryStr = callbackUrl.slice(qIdx + 1);
  }
  const params = new URLSearchParams(queryStr);
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = params.get(k) ?? params.get(k.toLowerCase());
      if (v !== null) return v;
    }
    return null;
  };
  const success = (pick('status') ?? '').toLowerCase() === 'success';
  return {
    status: success ? 'success' : 'failed',
    merchantTrxRef: pick('merchantTrxRef'),
    amount: params.get('amount') ? Number(params.get('amount')) : null,
    aadeTransactionId: pick('aadeTransactionId'),
    aadeProviderSignature: pick('aadeProviderSignature'),
    providerRef: pick('transactionId'),
    errorCode: pick('errorCode'),
  };
}

export const vivaAdapter: PaymentGatewayAdapter = {
  key: 'viva',
  name: 'Viva.com Terminal (Griechenland)',
  docsUrl:
    'https://developer.viva.com/apis-for-point-of-sale/card-terminal-apps/android-app/sale/',
  integration:
    'Viva.com Terminal App-to-App auf demselben Gerät (app-to-app sale). Basis für Viva Fiscalisation (myDATA Typ 7/8 über aadeProviderSignature/aadeTransactionId).',
  hostedCheckout: false,
  limitations: [
    'App-to-App-Flow (createPayment/Deep-Link + serverseitige Verifikation via /checkout/v2/transactions) ist implementiert; der Ergebnis-Rücklauf läuft über den POS-Geräte-Callback, keine Webhook-Notifications (verifyWebhook wirft bewusst).',
    'Die myDATA-Metadaten der App (aadeTransactionId/aadeProviderSignature) aus dem Callback-URL fließen noch NICHT automatisch in die myDATA-Kette — der Bauschritt nach der Viva-Fiscal-Freischaltung (fiscal flags).',
    'Refunds am Terminal werden in der Viva-App/DEMO-Umgebung ausgelöst; der Adapter kann sie noch nicht senden.',
  ],
  fields: [
    {
      key: 'clientId',
      label: 'Client ID (Merchant ID / OAuth ID)',
      secret: false,
      required: true,
      help: 'Demo-Portal (demo.vivapayments.com) → Settings → API Access → „POS APIs Credentials" → generiertes ID-Paar. Diese Credentials gehören zum OAuth2-Token-Endpunkt der Accounts-Umgebung (demo-accounts.vivapayments.com/connect/token), nicht zum Portal-Host. Im Test-Modus die Demo-Credentials eintragen, im Live-Modus die Live-Credentials.',
    },
    {
      key: 'clientSecret',
      label: 'Client Secret',
      secret: true,
      required: true,
      help: 'Wird nur einmal angezeigt. Wir nutzen es server-seitig für den OAuth2-Token-Abruf und Webhook-Signaturprüfung.',
    },
    {
      key: 'merchantId',
      label: 'Merchant ID (Für den Deep-Link)',
      secret: false,
      required: true,
      help: 'Demo-Portal → Einstellungen → Händlerdaten ("Merchant ID", 10-stellig). Der Terminal-App-Deep-Link braucht sie als `merchantid`-Parameter; die Client-ID oben ist NICHT diese ID.',
    },
  ],

  async testConnection(ctx): Promise<TestOutcome> {
    try {
      const token = (await gatewayFetch<{ access_token?: string }>(
        `${accountsBase(ctx)}/connect/token`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth(ctx)}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: 'grant_type=client_credentials',
        },
      )) as { access_token?: string } | null;
      if (!token?.access_token) {
        throw new GatewayError(
          'Viva-Token-Endpunkt hat kein access_token zurückgegeben.',
        );
      }
      return { ok: true, message: 'Viva akzeptiert die Credentials.' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  },

  async createPayment(ctx, input): Promise<CreatePaymentResult> {
    // App-to-app: the POS device opens this custom-scheme URL and the Viva
    // Terminal app takes over on the same phone/tablet. There is no hosted
    // page and no reader SDK — checkoutUrl stays null, the deep link rides
    // the create response. Outcome verification is server-side: fetchStatus
    // resolves the terminal app's transaction reference against Viva's
    // transaction API with the merchant's own credentials, so whatever the
    // callback URL claims never books a bill on its own.
    const merchantId = ctx.credentials.merchantId;
    if (!merchantId) {
      throw new GatewayError(
        'Viva: im Connection-Profil fehlt die Merchant ID für den Terminal-Deep-Link.',
      );
    }
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new GatewayError(
        'Viva: Betrag muss ein positiver Integer in Minor Units sein.',
      );
    }
    return Promise.resolve({
      providerRef: input.reference,
      checkoutUrl: null,
      deepLink: buildSaleDeepLink({
        merchantId,
        appId: VIVA_APP_ID,
        amountMinor: input.amountMinor,
        clientTitle: input.description.slice(0, 50),
        customerTrns: input.description.slice(0, 200),
        clientTrxRef: input.reference,
      }),
    });
  },

  /**
   * Server-side resolution of a terminal sale. `providerRef` is what the
   * terminal app's callback reported (from parseSaleResult: the provider
   * transaction id); we ask Viva's transaction API with our own token and
   * only then decide PAID — the callback alone never books anything.
   */
  async fetchStatus(ctx, providerRef): Promise<RemoteStatus> {
    if (!providerRef) {
      throw new GatewayError(
        'Viva: keine Transaktions-Referenz zum Nachschlagen.',
      );
    }
    const token = await vivaToken(ctx);
    const trx = await gatewayFetch<{
      transactionId?: string;
      statusId?: string;
      amount?: number;
      currencyCode?: number | string;
      orderCode?: number | string;
    }>(
      `${apiBase(ctx)}/checkout/v2/transactions/${encodeURIComponent(providerRef)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const paid = trx?.statusId === 'F';
    // ISO 4217 numeric (978 = EUR), as documented for transaction payloads.
    const currency = iso4217NumericToAlpha(String(trx?.currencyCode ?? ''));
    if (!paid) {
      // Terminal sales fail synchronously (E or R) — no async PENDING limbo.
      throw new GatewayError(
        `Viva-Transaktion ${providerRef} ist nicht abgeschlossen (statusId=${trx?.statusId ?? 'unbekannt'}).`,
      );
    }
    return {
      state: 'PAID',
      paidMinor: Number(trx?.amount ?? 0),
      requestedMinor: Number(trx?.amount ?? 0),
      currency,
      reference: null,
      providerPaymentId: trx?.transactionId ?? providerRef,
    };
  },

  /**
   * Viva verifiziert eine Webhook-URL, indem es sie per GET aufruft und
   * erwartet, dass die Antwort den Webhook-Key als JSON ausgibt
   * (`{"Key":"..."}`). Den Key holt Viva selbst über
   * `GET /acquiring/v1/webhooks/token` mit Basic Auth — wir fragen ihn mit den
   * Merchant-Credentials ab und geben ihn unverändert zurück.
   *
   * Der Key belegt nur, dass die URL zu diesem Merchant gehört. Er ist kein
   * Zahlungsnachweis; eingehende Notifications werden weiterhin von
   * `verifyWebhook` geprüft (im Skeleton: abgelehnt).
   */
  async webhookHandshake(ctx): Promise<Record<string, string>> {
    const body = await gatewayFetch<{ Key?: string }>(
      `${apiBase(ctx)}/acquiring/v1/webhooks/token`,
      { headers: { Authorization: `Basic ${basicAuth(ctx)}` } },
    );
    const key = body?.Key;
    if (typeof key !== 'string' || key.length === 0) {
      throw new GatewayError(
        'Viva hat keinen Webhook-Verifikationsschlüssel zurückgegeben.',
      );
    }
    return { Key: key };
  },

  verifyWebhook(): VerifiedWebhook {
    // Die URL-Verifikation (GET-Handshake, siehe webhookHandshake) ist
    // implementiert, die Signaturprüfung eingehender Notifications noch nicht.
    // Ein unbestätigter Webhook darf niemals als Zahlungsnachweis durchgehen —
    // deswegen hier weiterhin hart ablehnen.
    throw new GatewayError(
      'Viva-Webhook-Notifications werden in diesem Skeleton-Bauschritt noch nicht verarbeitet (bewusst aus Sicherheitsgründen abgelehnt). Die URL-Verifikation per GET ist dagegen möglich.',
    );
  },
};
