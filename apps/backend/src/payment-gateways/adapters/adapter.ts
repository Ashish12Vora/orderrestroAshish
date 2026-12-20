// The contract every payment gateway implements. Each adapter owns its
// provider's request shapes, status vocabulary and webhook signature scheme;
// nothing outside this folder knows how any one gateway works.
//
// Security rule for adapters: a webhook only PROVES the sender and names the
// payment. It never decides the outcome. The outcome always comes from
// `fetchStatus`, a server-to-server call made with the merchant's secret.

export type GatewayModeKey = 'TEST' | 'LIVE';

export interface GatewayField {
  key: string;
  label: string;
  /** Secret fields are encrypted at rest, write-only in the UI, never returned. */
  secret: boolean;
  required: boolean;
  help?: string;
  /** Shape check run before saving, e.g. key prefix per mode. */
  validate?: (value: string, mode: GatewayModeKey) => string | null;
}

export interface GatewayContext {
  mode: GatewayModeKey;
  credentials: Record<string, string>;
}

export interface CreatePaymentInput {
  amountMinor: number;
  currency: string;
  /** Our GatewayPayment id; the provider echoes it back. */
  reference: string;
  description: string;
  returnUrl: string;
  /** Server-to-server notification URL, for providers that take one per request. */
  notifyUrl: string;
  customer?: { name?: string; phone?: string; email?: string };
}

/** Client secret for a payment that already exists at the provider (card-present). */
export interface ClientSecretResult {
  clientSecret: string;
}

export interface CreatePaymentResult {
  providerRef: string;
  /** Hosted page for the payer, or null for in-person payments collected on a reader. */
  checkoutUrl: string | null;
  /**
   * Card-present only: the PaymentIntent's client secret for the POS browser
   * SDK (collectPaymentMethod/processPayment). Not a card secret and useless
   * without the reader; returned on create, not persisted.
   */
  clientSecret?: string;
  /**
   * App-to-app only: a custom-scheme URL (vivapayclient://…) the POS device
   * opens so the provider's terminal app takes over. Not a guest-facing web
   * link; never persisted — the create response is its only carrier.
   */
  deepLink?: string;
}

export interface RemoteStatus {
  state: 'PAID' | 'PENDING' | 'FAILED' | 'EXPIRED';
  /** What the provider says was actually paid (minor units). */
  paidMinor: number;
  /** What the provider says was requested (minor units). */
  requestedMinor: number;
  currency: string;
  /** Our reference as the provider stored it, when it echoes one. */
  reference?: string | null;
  providerPaymentId?: string | null;
}

export interface VerifiedWebhook {
  /** Unique per provider event, for duplicate suppression. */
  eventId: string;
  /**
   * A provider-supplied id that older deployments used as the dedup key. It
   * is untrusted, so it is only used to recognise events recorded before we
   * switched to signed-body hashes — never as the primary key.
   */
  legacyEventId?: string | null;
  /** The hosted checkout this event is about, or null if it is not about one. */
  providerRef: string | null;
}

export interface RefundInput {
  /** The provider's id for the captured payment (what the refund is made against). */
  providerPaymentId: string;
  amountMinor: number;
  currency: string;
  /** Our GatewayRefund id; used as the provider-side idempotency key where one exists. */
  reference: string;
}

export interface RefundResult {
  providerRefundId: string;
  /** `PENDING` = accepted and still processing at the provider. */
  state: 'DONE' | 'PENDING';
}

/** Result of asking the provider what actually happened to a refund. */
export interface RefundRemoteStatus {
  providerRefundId: string;
  state: 'DONE' | 'PENDING' | 'FAILED';
}

export interface TestOutcome {
  ok: boolean;
  message: string;
}

export interface PaymentGatewayAdapter {
  readonly key: string;
  readonly name: string;
  readonly docsUrl: string;
  readonly integration: string;
  /** Which fields are needed. Webhook secret is required to accept webhooks. */
  readonly fields: GatewayField[];
  /**
   * Card-present only: a one-time connection token so the POS browser can
   * attach a physical reader to the merchant account without holding the
   * secret key. Absent = this gateway has no in-person reader flow.
   */
  cardPresentConnectionToken?(ctx: GatewayContext): Promise<{
    secret: string;
  }>;
  /**
   * Card-present only: the browser SDK's key for a payment that already
   * exists at the provider (a reused attempt after a POS reload).
   */
  cardPresentClientSecret?(
    ctx: GatewayContext,
    providerRef: string,
  ): Promise<{
    clientSecret: string;
  }>;
  /** Cashfree-style providers insist on a payer phone. */
  readonly requiresCustomerPhone?: boolean;
  /**
   * True when `createPayment` returns a guest-facing link (`checkoutUrl`).
   * Card-present adapters leave it null, so the POS must not offer the
   * online-payment panel for them — the button would create an intent with
   * nothing for the guest to open.
   */
  readonly hostedCheckout?: boolean;
  /** Honest list of what is not implemented. */
  readonly limitations: string[];
  /**
   * Refund against a captured payment. Absent = this adapter cannot refund and
   * the UI says so. Must throw GatewayError on a definite rejection; a thrown
   * `GatewayError` with no `status` means the outcome is unknown (timeout).
   */
  refund?(ctx: GatewayContext, input: RefundInput): Promise<RefundResult>;
  /**
   * Provider-side lookup for a refund whose result we never recorded (e.g. the
   * process died between the refund call and the follow-up write). Absent =
   * this adapter cannot verify refunds; stale rows stay in the review list.
   */
  fetchRefundStatus?(
    ctx: GatewayContext,
    providerRefundId: string,
  ): Promise<RefundRemoteStatus>;

  testConnection(ctx: GatewayContext): Promise<TestOutcome>;
  /**
   * Optional: answer the provider's URL-verification call. Some providers
   * (Viva) verify a webhook URL by GETting it before they will accept it, and
   * expect the endpoint to echo a per-merchant key. Returning that key only
   * proves the URL belongs to this merchant; it is NOT a payment proof, and
   * incoming notifications still go through `verifyWebhook`.
   * Absent = this provider has no such handshake and the GET route stays closed.
   */
  webhookHandshake?(ctx: GatewayContext): Promise<Record<string, string>>;
  createPayment(
    ctx: GatewayContext,
    input: CreatePaymentInput,
  ): Promise<CreatePaymentResult>;
  fetchStatus(ctx: GatewayContext, providerRef: string): Promise<RemoteStatus>;
  /** Throws if the signature is missing, wrong or too old. */
  verifyWebhook(
    ctx: GatewayContext,
    headers: Record<string, string | undefined>,
    rawBody: string,
  ): VerifiedWebhook;
}

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
