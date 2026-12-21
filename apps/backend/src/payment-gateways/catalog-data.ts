// Country -> gateway catalog (built-in rows). Data only: payment behaviour
// comes from the adapter named in `adapter`, never from this file, so a
// provider can be added, retired or re-pointed here without touching payment
// logic. At start-up these rows are written to payment_gateway_catalog; an
// administrator can switch them off or add their own "custom" rows there.
//
// RESEARCH RECORD - 2026-11-05. Selection criteria: (1) offers a hosted
// checkout or payment-link API usable without handling card data; (2) is an
// established acquirer/aggregator that serves merchants in that country
// according to its own documentation or its regulator; (3) breadth of
// documented developer APIs. The order is NOT a ranking. Vendor documents
// were read for Razorpay, Stripe, Cashfree and M-Pesa (the four with adapters);
// the others were checked only for country availability from the sources
// below and have no adapter, so they are listed for reference and are not
// presented as working integrations.
export interface CatalogSeed {
  key: string;
  name: string;
  countries: string[];
  integration: string;
  docsUrl: string;
  adapter: string | null;
  notes?: string;
  sources: string[];
  active?: boolean;
}

export const RESEARCHED_AT = '2026-12-10';

const S = {
  razorpay:
    'https://razorpay.com/docs/api/payments/payment-links/create-standard',
  razorpayWh: 'https://razorpay.com/docs/webhooks/validate-test/',
  stripeCheckout: 'https://docs.stripe.com/api/checkout/sessions/create',
  stripeWh: 'https://docs.stripe.com/webhooks',
  cashfree:
    'https://www.cashfree.com/docs/api-reference/payments/latest/payment-links/create-payment-link',
  rbi: 'https://www.business-standard.com/finance/news/payu-secures-final-rbi-approval-as-online-payment-aggregator-125051301470_1.html',
  ccavenue:
    'https://www.ccavenue.com/pr/infibeam-avenues-receives-rbis-final-authorisation-for-payment-aggregator-licence',
  phonepe: 'https://developer.phonepe.com/payment-gateway',
  braintree:
    'https://support.wix.com/en/article/setting-up-braintree-as-a-payment-gateway',
  paycomet: 'https://paycomet.com/en/payment-methods/spain',
  redsys: 'https://docs.monei.com/onboarding/connect-redsys-tpv-virtual/',
  mpesa: 'https://developer.safaricom.co.ke/APIs/MpesaExpressSimulate',
  mpesaQuery: 'https://developer.safaricom.co.ke/APIs/MpesaExpressQuery',
  mpDocs:
    'https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro-preferences/create-preference/post',
  mpSites: 'https://www.mercadopago.com.br/developers/en/reference',
  openpix: 'https://developers.openpix.com.br/api',
  openpixWh:
    'https://developers.openpix.com.br/docs/webhook/seguranca/webhook-hmac',
};

const NO_ADAPTER = 'No OrderRestro integration yet: listed for reference only.';

/** A researched provider with no adapter yet: listed, never takes credentials. */
function ref(
  key: string,
  name: string,
  countries: string[],
  integration: string,
  docsUrl: string,
  note?: string,
  active = true,
): CatalogSeed {
  return {
    key,
    name,
    countries,
    integration,
    docsUrl,
    adapter: null,
    notes: note ? `${NO_ADAPTER} ${note}` : NO_ADAPTER,
    sources: [docsUrl],
    active,
  };
}

export const BUILTIN_CATALOG: CatalogSeed[] = [
  {
    key: 'razorpay',
    name: 'Razorpay',
    countries: ['IN'],
    integration: 'Hosted Payment Link',
    docsUrl: S.razorpay,
    adapter: 'razorpay',
    sources: [S.razorpay, S.razorpayWh],
  },
  {
    key: 'cashfree',
    name: 'Cashfree Payments',
    countries: ['IN'],
    integration: 'Hosted Payment Link',
    docsUrl: S.cashfree,
    adapter: 'cashfree',
    notes: 'Needs the payer phone number for each link.',
    sources: [S.cashfree],
  },
  {
    key: 'payu',
    name: 'PayU',
    countries: ['IN'],
    integration: 'Hosted checkout',
    docsUrl: 'https://docs.payu.in/',
    adapter: null,
    notes: NO_ADAPTER,
    sources: [S.rbi],
  },
  {
    key: 'ccavenue',
    name: 'CCAvenue',
    countries: ['IN'],
    integration: 'Hosted checkout',
    docsUrl: 'https://www.ccavenue.com/',
    adapter: null,
    notes: NO_ADAPTER,
    sources: [S.ccavenue],
  },
  {
    key: 'billdesk',
    name: 'BillDesk',
    countries: ['IN'],
    integration: 'Hosted checkout',
    docsUrl: 'https://www.billdesk.com/',
    adapter: null,
    notes:
      NO_ADAPTER +
      ' RBI authorisation date was not confirmed from a primary source.',
    sources: [
      'https://www.medianama.com/2023/02/223-full-list-who-is-and-isnt-allowed-to-operate-as-a-payment-aggregator-in-india/',
    ],
  },
  {
    key: 'phonepe',
    name: 'PhonePe Payment Gateway',
    countries: ['IN'],
    integration: 'Hosted checkout / payment links',
    docsUrl: S.phonepe,
    adapter: null,
    notes:
      NO_ADAPTER +
      ' Off by default: onboarding requirements were not confirmed.',
    sources: [S.phonepe],
    active: false,
  },
  {
    key: 'stripe',
    name: 'Stripe',
    countries: [
      'US',
      'GB',
      'DE',
      'FR',
      'IT',
      'ES',
      'NL',
      'CH',
      'CA',
      'AU',
      'JP',
      'BR',
      'MX',
    ],
    integration: 'Hosted Checkout page',
    docsUrl: 'https://docs.stripe.com/payments/checkout',
    adapter: 'stripe',
    notes:
      'Not listed for India, China, Russia, South Korea, Indonesia, Türkiye or Saudi Arabia: Stripe does not onboard merchants there (India is invite-only).',
    sources: [
      S.stripeCheckout,
      S.stripeWh,
      'https://wise.com/us/blog/stripe-international',
    ],
  },
  {
    key: 'stripe-terminal',
    name: 'Stripe Terminal (card reader)',
    countries: [
      'US',
      'CA',
      'SG',
      'GB',
      'IE',
      'AU',
      'NZ',
      'FR',
      'DE',
      'NL',
      'AT',
      'BE',
      'DK',
      'ES',
      'SE',
      'MY',
      'CZ',
      'PT',
      'FI',
      'LU',
      'IT',
      'CH',
      'NO',
      'PL',
      'JP',
      'BG',
      'CY',
      'EE',
      'HR',
      'HU',
      'LI',
      'LT',
      'LV',
      'MT',
      'RO',
      'SI',
      'SK',
    ],
    integration: 'Card reader on the counter, driven from the till',
    docsUrl:
      'https://docs.stripe.com/terminal/payments/collect-card-payment?terminal-sdk-platform=server-driven',
    adapter: 'stripe-terminal',
    notes:
      "Needs a Stripe smart reader (BBPOS WisePOS E or Stripe Reader S700/S710) registered to the account, in the same country as the Stripe account, charging in that country's currency. Countries are those where Stripe lists smart readers without a preview tag; Mexico, Hong Kong and Gibraltar are left out. Not run against a real reader by us: test with a Stripe simulated reader first.",
    sources: [
      'https://docs.stripe.com/terminal/payments/regional',
      'https://docs.stripe.com/terminal/payments/collect-card-payment?terminal-sdk-platform=server-driven',
    ],
  },
  {
    key: 'paypal-braintree',
    name: 'PayPal / Braintree',
    countries: ['US', 'GB'],
    integration: 'Hosted checkout / Drop-in',
    docsUrl: 'https://developer.paypal.com/braintree/docs',
    adapter: null,
    notes: NO_ADAPTER,
    sources: [S.braintree],
  },
  {
    key: 'paypal',
    name: 'PayPal',
    countries: [
      'US',
      'GB',
      'DE',
      'FR',
      'IT',
      'ES',
      'NL',
      'CA',
      'AU',
      'JP',
      'MX',
      'BR',
      'CH',
    ],
    integration: 'Hosted checkout',
    docsUrl: 'https://developer.paypal.com/docs/checkout/',
    adapter: null,
    notes: NO_ADAPTER,
    sources: [
      'https://developer.paypal.com/docs/checkout/advanced/eligibility',
    ],
  },
  {
    key: 'square',
    name: 'Square',
    countries: ['US', 'CA', 'AU', 'GB', 'JP', 'ES', 'FR'],
    integration: 'Square-hosted checkout payment link',
    docsUrl:
      'https://developer.squareup.com/reference/square/checkout-api/create-payment-link',
    adapter: 'square',
    notes:
      'Needs an access token and your Square location id. The currency must be the one your Square location sells in. Country availability was not re-verified in this pass.',
    sources: [
      'https://developer.squareup.com/reference/square/checkout-api/create-payment-link',
    ],
  },
  {
    key: 'adyen',
    name: 'Adyen',
    countries: ['US', 'GB', 'ES'],
    integration: 'Pay by Link / hosted checkout',
    docsUrl: 'https://docs.adyen.com/',
    adapter: null,
    notes:
      NO_ADAPTER + ' Country availability was not re-verified in this pass.',
    sources: [],
  },
  {
    key: 'worldpay',
    name: 'Worldpay',
    countries: ['US', 'GB'],
    integration: 'Hosted payment pages',
    docsUrl: 'https://developer.worldpay.com/',
    adapter: null,
    notes:
      NO_ADAPTER + ' Country availability was not re-verified in this pass.',
    sources: [],
  },
  {
    key: 'checkout-com',
    name: 'Checkout.com',
    countries: ['GB'],
    integration: 'Hosted payment links',
    docsUrl: 'https://www.checkout.com/docs',
    adapter: null,
    notes:
      NO_ADAPTER + ' UK headquartered; no merchant-country list was found.',
    sources: [],
  },
  {
    key: 'redsys',
    name: 'Redsys',
    countries: ['ES'],
    integration: 'TPV Virtual (redirect)',
    docsUrl: 'https://pagosonline.redsys.es/',
    adapter: null,
    notes: NO_ADAPTER + ' Needs a contract with a Spanish acquiring bank.',
    sources: [S.redsys],
  },
  {
    key: 'paycomet',
    name: 'PAYCOMET',
    countries: ['ES'],
    integration: 'Hosted payment page',
    docsUrl: 'https://docs.paycomet.com/',
    adapter: null,
    notes: NO_ADAPTER + ' Authorised by the Bank of Spain per its own site.',
    sources: [S.paycomet],
  },
  {
    key: 'mpesa',
    name: 'M-Pesa (Safaricom)',
    countries: ['KE'],
    integration: 'STK Push (Lipa na M-Pesa)',
    docsUrl: S.mpesa,
    adapter: 'mpesa',
    notes:
      'For restaurants billing in Kenyan shillings (KES). The customer authorises on their phone; there is no checkout page to open. Safaricom must be able to reach the callback URL over public HTTPS on port 443.',
    sources: [S.mpesa, S.mpesaQuery],
  },

  {
    key: 'mercadopago',
    name: 'Mercado Pago',
    countries: ['BR', 'MX', 'AR', 'CL', 'CO', 'PE', 'UY'],
    integration: 'Checkout Pro hosted page (cards, Pix, cash vouchers, wallet)',
    docsUrl: S.mpDocs,
    adapter: 'mercadopago',
    notes:
      'Charges in the local currency of the country only (BRL, MXN, ARS, CLP, COP, PEN, UYU).',
    sources: [S.mpDocs, S.mpSites],
  },
  {
    key: 'openpix',
    name: 'OpenPix (Woovi)',
    countries: ['BR'],
    integration: 'Pix charge with QR code',
    docsUrl: S.openpix,
    adapter: 'openpix',
    notes: 'Pix only, BRL only. Test mode uses the separate Woovi sandbox.',
    sources: [S.openpix, S.openpixWh],
  },
  {
    key: 'mollie',
    name: 'Mollie',
    countries: ['NL', 'DE', 'FR', 'IT', 'ES', 'GB'],
    integration:
      'Hosted checkout (iDEAL, cards, Bancontact, SEPA, Satispay, Bizum)',
    docsUrl: 'https://docs.mollie.com/reference/create-payment',
    adapter: 'mollie',
    notes:
      'Methods shown depend on your Mollie profile. Zero-decimal currencies are not offered.',
    sources: [
      'https://docs.mollie.com/reference/create-payment',
      'https://docs.mollie.com/docs/webhooks',
    ],
  },
  {
    key: 'moyasar',
    name: 'Moyasar',
    countries: ['SA'],
    integration: 'Hosted invoice page (mada, cards, Apple Pay, STC Pay)',
    docsUrl: 'https://docs.moyasar.com/api/invoices/01-create-invoice',
    adapter: 'moyasar',
    notes:
      'SAR only. Add this server’s IP to your Moyasar Allowed IPs list before going Live.',
    sources: ['https://docs.moyasar.com/api/invoices/01-create-invoice'],
  },
  {
    key: 'midtrans',
    name: 'Midtrans',
    countries: ['ID'],
    integration:
      'Snap hosted payment page (GoPay, QRIS, virtual accounts, cards)',
    docsUrl: 'https://docs.midtrans.com/docs/snap-snap-integration-guide',
    adapter: 'midtrans',
    notes:
      'IDR only, whole rupiah. Set the Payment Notification URL once on the Midtrans dashboard (Settings → Configuration); Midtrans has no per-payment notification URL.',
    sources: [
      'https://docs.midtrans.com/docs/snap-snap-integration-guide',
      'https://docs.midtrans.com/docs/https-notification-webhooks',
      'https://docs.midtrans.com/docs/get-status-api-requests',
    ],
  },
  {
    key: 'xendit',
    name: 'Xendit',
    countries: ['ID'],
    integration:
      'Payment Sessions hosted checkout (QRIS, e-wallets, virtual accounts, cards)',
    docsUrl: 'https://docs.xendit.co/apidocs/create-session',
    adapter: 'xendit',
    notes:
      'IDR only, whole rupiah. Needs your dashboard webhook verification token; set the webhook URL once on the Xendit dashboard.',
    sources: [
      'https://docs.xendit.co/apidocs/create-session.md',
      'https://docs.xendit.co/apidocs/get-session.md',
      'https://docs.xendit.co/docs/handling-webhooks.md',
    ],
  },
  {
    key: 'yookassa',
    name: 'YooKassa',
    countries: ['RU'],
    integration: 'Hosted payment page (bank cards, SBP, YooMoney, SberPay)',
    docsUrl:
      'https://yookassa.ru/developers/payment-acceptance/getting-started/quick-start',
    adapter: 'yookassa',
    notes:
      'RUB only. Off by default: sanctions and local law may bar you or your bank from using Russian providers. Check before enabling. Notifications are unsigned; the payment is always re-read.',
    sources: [
      'https://yookassa.ru/developers/payment-acceptance/getting-started/quick-start',
      'https://yookassa.ru/developers/using-api/webhooks',
    ],
    active: false,
  },
  {
    key: 'komoju',
    name: 'KOMOJU',
    countries: ['JP'],
    integration:
      'Hosted checkout page (cards, konbini, bank transfer, PayPay and more)',
    docsUrl:
      'https://docs.komoju.com/en/api-reference/2025-01-28/create-session.md',
    adapter: 'komoju',
    notes:
      'JPY only. Needs your secret key and the secret token of a webhook you create under Manage → Webhooks. Konbini and bank transfers confirm only when the customer has paid.',
    sources: [
      'https://docs.komoju.com/en/api-reference/2025-01-28/create-session.md',
      'https://docs.komoju.com/en/docs/introduction/webhooks.md',
    ],
  },
  {
    key: 'iyzico',
    name: 'iyzico',
    countries: ['TR'],
    integration: 'Checkout Form hosted payment page',
    docsUrl:
      'https://docs.iyzico.com/en/payment-methods/checkoutform/cf-implementation/cf-initialize',
    adapter: 'iyzico',
    notes:
      'Needs fixed buyer details (identity number, email, phone, city, address) that OrderRestro sends with every payment. Single payment only (no instalments).',
    sources: [
      'https://docs.iyzico.com/en/payment-methods/checkoutform/cf-implementation/cf-initialize',
      'https://docs.iyzico.com/en/payment-methods/checkoutform/cf-implementation/cf-retrieve',
    ],
  },
  // ---- Researched, not yet integrated (reference only) -----------------------
  ref(
    'alipay',
    'Alipay (Ant Group)',
    ['CN'],
    'Alipay QR / WAP payment',
    'https://global.alipay.com/docs',
    'Domestic acquiring needs a mainland-China business entity.',
  ),
  ref(
    'wechatpay',
    'WeChat Pay',
    ['CN'],
    'Native (QR) / H5 payment',
    'https://pay.weixin.qq.com/doc/global/v3/en/4012791837',
    'Merchant accounts need a mainland-China business entity.',
  ),
  ref(
    'gmo-pg',
    'GMO Payment Gateway',
    ['JP'],
    'Hosted link payment',
    'https://www.gmo-pg.com/en/',
  ),
  ref(
    'moneris',
    'Moneris',
    ['CA'],
    'Moneris Checkout',
    'https://developer.moneris.com/',
  ),
  ref(
    'tyro',
    'Tyro Payments',
    ['AU'],
    'Pay API / hosted',
    'https://docs.tyro.com/',
  ),
  ref(
    'conekta',
    'Conekta',
    ['MX'],
    'Hosted checkout (cards, OXXO, SPEI)',
    'https://developers.conekta.com/',
  ),
  ref('paytr', 'PayTR', ['TR'], 'iFrame / Link API', 'https://dev.paytr.com/'),
  ref(
    'hyperpay',
    'HyperPay',
    ['SA'],
    'COPYandPAY hosted form (mada)',
    'https://wordpresshyperpay.docs.oppwa.com/',
  ),
  ref(
    'toss-payments',
    'Toss Payments',
    ['KR'],
    'Payment window (cards, Toss Pay, KakaoPay)',
    'https://docs.tosspayments.com/',
    'Not built: no server-side payment-link API could be confirmed (its normal flow needs a JavaScript SDK on the merchant page) and its docs were unreadable.',
  ),
  ref(
    'portone',
    'PortOne',
    ['KR'],
    'Unified checkout over Korean PGs',
    'https://developers.portone.io/',
  ),
  ref(
    'tbank-acquiring',
    'T-Bank (Tinkoff) Acquiring',
    ['RU'],
    'Hosted payment form',
    'https://www.tbank.ru/kassa/dev/payments/',
    'Off by default: see YooKassa note.',
    false,
  ),
  ref(
    'datatrans',
    'Datatrans',
    ['CH'],
    'Redirect / Lightbox (TWINT, PostFinance, cards)',
    'https://docs.datatrans.ch/',
  ),
  ref(
    'payrexx',
    'Payrexx',
    ['CH'],
    'Payment gateway pages (TWINT, PostFinance)',
    'https://developers.payrexx.com/',
  ),
];

/** Countries the built-in catalog covers, plus names for the picker. */
export const COUNTRY_NAMES: Record<string, string> = {
  US: 'United States',
  CN: 'China',
  DE: 'Germany',
  JP: 'Japan',
  IN: 'India',
  GB: 'United Kingdom',
  FR: 'France',
  IT: 'Italy',
  CA: 'Canada',
  BR: 'Brazil',
  RU: 'Russia',
  KR: 'South Korea',
  AU: 'Australia',
  MX: 'Mexico',
  ES: 'Spain',
  KE: 'Kenya',
  ID: 'Indonesia',
  NL: 'Netherlands',
  TR: 'Türkiye',
  SA: 'Saudi Arabia',
  CH: 'Switzerland',
  AR: 'Argentina',
  CL: 'Chile',
  CO: 'Colombia',
  PE: 'Peru',
  UY: 'Uruguay',
};
