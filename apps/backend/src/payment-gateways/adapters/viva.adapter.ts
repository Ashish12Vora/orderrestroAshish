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
 * App-to-app sale deep link. The POS opens this URL on the same device; the
 * Viva Terminal app takes over, prints/collects, and returns via callback
 * `instoreapp://result?...` carrying the AADE fiscal fields.
 *
 * Documented request parameters (Viva App-to-app Sale request):
 *  - merchantid / appid  client identity
 *  - amount              minor units (e.g. cents)
 *  - clientTitle         visible on the terminal screen
 *  - customerTrns        short description shown on the receipt
 *  - clientTrxRef        our idempotent reference (echoed back)
 *  - showTransaction     show the transaction on the terminal screen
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
    merchantid: input.merchantId,
    appid: input.appId,
    amount: String(input.amountMinor),
    clientTitle: input.clientTitle,
    clientTrxRef: input.clientTrxRef,
    showTransaction: 'true',
    preauth: 'false',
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
  limitations: [
    'SKELETT-Stand: Webhooks von Viva werden noch nicht verifiziert (verifyWebhook wirft bewusst); die Zahlungsergebnis-Metadaten der App (aadeTransactionId/aadeProviderSignature) fließen noch NICHT automatisch in die myDATA-Kette — das ist der Adapter-Bauschritt nach der Sandbox-Freischaltung (fiscal flags).',
    'Server-Statuslookup gegen /api/orders/{orderCode} ist nur für Smart-Checkout-Orders implementiert; Terminal-Zahlungen haben keine Order-Instanz, deren Status kommt aus dem App-Callback (parseSaleResult).',
    'Refunds am Terminal werden in der Viva-App/DEM-Umgebung ausgelöst; der Adapter kann sie noch nicht senden.',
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

  createPayment(): Promise<CreatePaymentResult> {
    // Der echte App-to-App-Flow erzeugt den Deep-Link am POS-Gerät (buildSaleDeepLink)
    // und verarbeitet das Ergebnis im Rückruf (parseSaleResult). Diese Methode wird erst
    // mit dem Adapter-Bauschritt nach der Sandbox-Freischaltung belegt.
    return Promise.reject(
      new GatewayError(
        'Viva createPayment ist im Skeleton noch nicht implementiert. Fuer den App-to-App-Flow buildSaleDeepLink/parseSaleResult verwenden; Anbindung an den POS-Bau folgt nach der Sandbox-Freischaltung.',
      ),
    );
  },

  fetchStatus(): Promise<RemoteStatus> {
    // Terminal-Zahlungen haben keine Server-Order; Status kommt aus dem App-Callback.
    return Promise.reject(
      new GatewayError(
        'Viva fetchStatus ist im Skeleton noch nicht implementiert.',
      ),
    );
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
