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

export interface CreatePaymentResult {
  providerRef: string;
  /**
   * Where to send the payer, or null for a `push` payment (the provider asks
   * the payer to authorise on their own phone instead of opening a page).
   */
  checkoutUrl: string | null;
  /**
   * How the payer authorises the payment. `hosted` (the default when omitted)
   * means there is a page at `checkoutUrl`; `push` means the provider sent a
   * prompt to the payer's phone, so there is no URL to visit and the client
   * must poll the payment's status to learn the result. A `push` adapter may
   * have nothing to verify in `verifyWebhook` (some send unsigned callbacks)
   * and rely on `fetchStatus`; either way the webhook body never decides the
   * outcome - the server-side status lookup does.
   */
  type?: 'hosted' | 'push';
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
   * ISO 4217 currencies this provider can charge. The server refuses to create a
   * payment in any other currency, so a Pix gateway can never be asked for euros.
   * Absent = no restriction beyond what the provider itself enforces.
   */
  readonly currencies?: string[];
  /**
   * For `push` payments: where the prompt appears. `phone` (the default) is the
   * payer's own phone; `reader` is a card reader on the counter. It only
   * changes the wording the till shows while it waits.
   */
  readonly pushTarget?: 'phone' | 'reader';
  /** Cashfree-style providers insist on a payer phone. */
  readonly requiresCustomerPhone?: boolean;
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

  /**
   * For providers whose webhook names a payment id rather than our checkout
   * (Mercado Pago). Called only after `verifyWebhook` succeeded and returned
   * `providerRef: null`; asks the provider which of our checkouts the event is
   * about. Must return null when it cannot tell. Never decides the outcome.
   */
  resolveWebhookRef?(
    ctx: GatewayContext,
    rawBody: string,
  ): Promise<string | null>;

  testConnection(ctx: GatewayContext): Promise<TestOutcome>;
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
