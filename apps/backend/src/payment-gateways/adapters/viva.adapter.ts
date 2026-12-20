import {
  GatewayError,
  type CreatePaymentInput,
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
// The demo and live hosts differ; the mode picks the host. Demo accounts use
// a fixed 2FA code ('111111') — that is a portal login fact, not a secret.
const base = (c: GatewayContext) =>
  c.mode === 'TEST'
    ? 'https://demo.vivapayments.com'
    : 'https://vivapayments.com';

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
      help: 'Demo-Portal → Settings → API Access → „POS APIs Credentials" oder „Smart Checkout Credentials" → generiertes ID-Paar. Im Test-Modus die Demo-Credentials (demo.vivapayments.com) eintragen, im Live-Modus die Live-Credentials.',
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
        `${base(ctx)}/connect/token`,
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

  async createPayment(
    _ctx: GatewayContext,
    _input: CreatePaymentInput,
  ): Promise<CreatePaymentResult> {
    // Der echte App-to-App-Flow erzeugt den Deep-Link am POS-Gerät (buildSaleDeepLink)
    // und verarbeitet das Ergebnis im Rückruf (parseSaleResult). Diese Methode wird erst
    // mit dem Adapter-Bauschritt nach der Sandbox-Freischaltung belegt.
    throw new GatewayError(
      'Viva createPayment ist im Skeleton noch nicht implementiert. Für den App-to-App-Flow buildSaleDeepLink/parseSaleResult verwenden; Anbindung an den POS-Bau folgt nach der Sandbox-Freischaltung.',
    );
  },

  async fetchStatus(
    _ctx: GatewayContext,
    _providerRef: string,
  ): Promise<RemoteStatus> {
    // Terminal-Zahlungen haben keine Server-Order; Status kommt aus dem App-Callback.
    throw new GatewayError(
      'Viva fetchStatus ist im Skeleton noch nicht implementiert.',
    );
  },

  verifyWebhook(): VerifiedWebhook {
    // Viva-Webhooks verlangen eine Validierungs-Handshake-Notifikation; wir haben das
    // im Skeleton bewusst NICHT implementiert. Ein unbestätigter Webhook darf niemals
    // als Zahlungsnachweis durchgehen — deswegen hier hart ablehnen.
    throw new GatewayError(
      'Viva webhooks werden in diesem Skeleton-Bauschritt noch nicht verarbeitet (bewusst aus Sicherheitsgründen abgelehnt).',
    );
  },
};
