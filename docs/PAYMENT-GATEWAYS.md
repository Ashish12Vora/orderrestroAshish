# Online payment gateways

Settings → **Payments** lets a restaurant take card / UPI / wallet payments through a
payment provider. The customer pays on the **provider's own hosted page**; OrderRestro
never sees or stores card numbers, CVVs or any card data.

## What works today

| Provider | Countries | Integration | Status |
|---|---|---|---|
| Razorpay | IN | Hosted Payment Link + refunds | Implemented. Signature verification, amount checks and settlement logic unit-tested. **Not yet run against a live Razorpay account** (only auth failure was seen against the real API) |
| Stripe | US, GB, DE, FR, IT, ES, NL, CH, CA, AU, JP, BR, MX | Hosted Checkout Session + refunds | Same status |
| Cashfree Payments | IN | Hosted Payment Link | Same status, plus: the webhook body shape is taken from Cashfree's docs (which differ across API versions) and was not exercised live. Confirmation never depends on it: the server always re-reads the link from Cashfree, and the customer return page triggers that re-read too |
| **Mercado Pago** | BR, MX, AR, CL, CO, PE, UY | Checkout Pro hosted page (cards, Pix, cash vouchers, wallet) + refunds | Implemented from the docs; unit-tested. **Not run against a Mercado Pago account.** The webhook signature layout (`id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, HMAC-SHA256) follows the commonly documented scheme and was not confirmed on a docs page; a rejected webhook is harmless because the customer return page and polling also confirm the payment |
| **OpenPix (Woovi)** | BR | Pix charge with QR + copy-and-paste code | Implemented from the docs; unit-tested. **Not run against a Woovi account.** Refunds are made in the Woovi dashboard. The webhook uses the documented HMAC-SHA1 `X-OpenPix-Signature` |
| **Mollie** | NL, DE, FR, IT, ES, GB | Hosted checkout (iDEAL, cards, Bancontact, SEPA, ...) + refunds | Implemented from the docs; unit-tested. **Not run against a Mollie account.** Mollie's payment webhook is unsigned by design (it only names the payment); OrderRestro always re-reads the payment before settling. Two-decimal currencies only; refund status is not re-checked automatically |
| **Moyasar** | SA | Hosted invoice page (mada, cards, Apple Pay, STC Pay) | Implemented from the docs; unit-tested. **Not run against a Moyasar account.** SAR only. The invoice callback's authenticity scheme is not documented where it could be read, so it is used only as a hint; the paid state is always read back from Moyasar. Refunds are made in Moyasar's dashboard. Live keys only work from your *Allowed IPs* list |
| **Midtrans** | ID | Snap hosted payment page (GoPay, QRIS, virtual accounts, cards) | Implemented from the docs; unit-tested. **Not run against a Midtrans account.** IDR only, whole rupiah. Midtrans has one notification URL per account: set it on its dashboard (Settings → Configuration → Payment Notification URL). The notification is verified with `SHA512(order_id + status_code + gross_amount + server key)`, and the paid state is always read back from Midtrans. Refunds are made in the Midtrans dashboard |
| **Xendit** | ID | Payment Sessions hosted checkout (QRIS, e-wallets, virtual accounts, cards) | Implemented from the docs; unit-tested. **Not run against a Xendit account.** IDR only, whole rupiah. The webhook URL is set once on the Xendit dashboard and is authenticated with your callback token (`x-callback-token`); the paid state is always read back from the session. Refunds are made in the Xendit dashboard |
| **Square** | US, CA, AU, GB, JP, ES, FR | Square-hosted checkout payment link for an order that carries our reference | Implemented from the docs; unit-tested. **Not run against a Square account.** Needs an access token and your location id; the currency must be the one your location sells in. Webhooks are only hints (the order is always re-read) and the order must be `COMPLETED` with nothing due. Refunds are made in the Square dashboard |
| **YooKassa** | RU (off by default) | Hosted payment page, one-stage capture | Implemented from the docs; unit-tested. **Not run against a YooKassa shop.** RUB only. Notifications are unsigned by YooKassa's design, so they are hints and the payment is always re-read. Sanctions and local law may stop you or your bank from using it. Refunds are made in the YooKassa dashboard |
| **KOMOJU** | JP | Hosted checkout page (cards, konbini, bank transfer, PayPay and more) | Implemented from the docs; unit-tested. **Not run against a KOMOJU account.** JPY only. Webhooks are set on the KOMOJU dashboard and verified with HMAC-SHA256 (`X-Komoju-Signature`) using your secret token; the paid state is read back from the session (`captured` only). Konbini and bank transfers confirm only when the customer has paid. Refunds are made in the KOMOJU dashboard |
| See *Providers listed but not integrated* below | see Settings → Payments | none | **Listed for reference only. OrderRestro cannot take payments through them yet** and refuses to store credentials for them |

### Providers listed but not integrated

These providers are in the catalog so you can see what exists in each country, but OrderRestro has no integration for them yet and they never take credentials: PayU, CCAvenue, BillDesk and PhonePe (India); PayPal, Braintree, Adyen, Worldpay, Checkout.com, Redsys and PAYCOMET (several countries); Alipay and WeChat Pay (China); GMO Payment Gateway (Japan); Moneris (Canada); Tyro (Australia); Conekta (Mexico); PayTR (Türkiye); HyperPay (Saudi Arabia); Toss Payments and PortOne (South Korea); T-Bank (Russia, off by default); Datatrans and Payrexx (Switzerland). China and South Korea therefore have no working gateway yet.

### Country and currency are enforced, not just filtered

* A provider's credentials can only be saved for a country it is listed for (`Mercado Pago is not available for India`),
  and only if one of your branches is in that country.
* A payment link is only created when the order's branch is in the country the gateway was set up for, and
  in a currency the gateway can charge (OpenPix: BRL only; Mercado Pago: the Latin-American currencies only).
* Russian providers are in the catalog but **off by default**: sanctions and local law may stop you or your bank
  from using them. An administrator has to switch them on knowingly.

### Scan-to-pay QR without a gateway (UPI, Pix, SEPA, QRIS)

Settings → Restaurant shows a **QR payment** field for the currencies that have a national QR scheme.
No provider account or API is involved: OrderRestro builds the QR from your own payee id with the exact
bill amount, shows it at checkout, on the customer display, on printed bills and on the shared bill page.

| Country (currency) | Scheme | You enter | What the customer scans with |
|---|---|---|---|
| India (INR) | UPI | UPI id (VPA) | any UPI app |
| Brazil (BRL) | Pix (BR Code) | Pix key + city | any bank app; the shared bill page also has *Copy Pix code* |
| Germany, France, Italy, Spain, Netherlands and the other SEPA euro countries (EUR) | EPC / GiroCode | IBAN | most European banking apps |
| Indonesia (IDR) | QRIS | your static QRIS text (starts `000201`) | any QRIS app |

**Payment is not confirmed automatically** for these: nothing talks to your bank. The cashier checks the bank
app and marks the bill paid, exactly as UPI always worked here. The payment is stored as method `UPI` (the
button and QR carry the scheme's own name, e.g. *Pix*; reports still group it as `UPI`).
Countries with no open national QR format (US, UK, Canada, Australia, Japan, Korea, Türkiye, Saudi Arabia,
Switzerland, China, Russia) get QR payments through a gateway: the *Pay online* link/QR on the checkout panel.
Mexico's CoDi and Switzerland's QR-bill need a bank-issued or structured-address setup and are not built yet.

"Implemented" is not "supported": before relying on a gateway in production, run one Test
payment end to end with your own sandbox account (see *Trying it*).

**Refunds:** Razorpay and Stripe refunds can be sent from OrderRestro (below). Cashfree refunds are made in
Cashfree's dashboard and recorded here as an *Other* refund. Test payments cannot be refunded (no money moved).

## Setup flow

1. **Choose your business country.** Only that country's gateways are shown (up to five).
   This filters the list; it does not decide where you may open an account. Availability,
   merchant approval, payment methods and settlement depend on the provider's current
   rules and your merchant account.
2. **Choose a gateway** (or add a *Custom provider*: a reference entry, or a pointer at one
   of the integrations above for a country not in the catalog).
3. **Enter credentials** — only the fields that provider needs. *Test* and *Live* credentials
   are stored separately. Secrets are write-only: after saving they show as "Saved" and can only be
   replaced or deleted. Keys of the wrong mode (a `rzp_live_` key in the Test slot, `sk_live_` for
   Test…) are rejected.
4. **Add the webhook** in the provider's dashboard using the URL shown for that mode. Test and
   Live have different URLs.
5. **Test connection**, then switch **Accept online payments** on. One gateway collects at a time.
6. Mode starts as **Test**. Going **Live** needs complete Live credentials, a passing credential
   check and typing `ENABLE LIVE PAYMENTS`.

## What Test mode means

A Test payment proves the wiring (link created, provider reached, webhook verified, status read
back). It moved **no real money**, so it does **not** mark the bill as paid. The UI says so.

## How a payment is confirmed

1. The cashier taps *Create payment link*. The **server** computes the balance from the bill
   (the client never sends an amount), converts it to integer minor units and creates the
   provider's hosted page. An open link for the same bill is reused, not duplicated.
2. The customer pays. The provider sends a webhook and redirects the customer to `/pay/return`.
3. **Neither is trusted for the outcome.** The webhook is verified (provider's documented
   signature scheme over the raw body, with a replay window where the provider supports one);
   it only names the payment. The server then asks the provider for the payment's real state with
   the merchant's secret key. Only if the provider says *paid*, in the *same currency*, for *exactly the amount
   requested*, is the bill settled.
4. Settlement is idempotent: an atomic claim plus the checkout `requestId` mean retries, duplicate
   webhooks and out-of-order events cannot double-pay. Duplicate event ids are recorded and ignored.
5. If money arrived but the bill cannot take it (edited, cancelled, already paid) or the provider
   reports a different amount, the payment is flagged **Needs review** in Settings → Payments;
   it is never silently dropped or applied.

## Refunds through the gateway

Orders → Refund. If the order was paid by an online payment, the dialog defaults to **Send it back to the
customer's original payment** (switch it off to refund by cash/UPI/store credit as before). The server:

1. checks the order and the payment can both still take that amount (cap = what the payment has not already
   refunded or reserved; cap = what the order still allows);
2. **reserves** the amount, then calls the provider **once** (Stripe with an idempotency key; Razorpay has none,
   so it is never retried automatically);
3. records the local refund (reports, stock return, VERI*FACTU) **only after the provider accepts it**.

Ambiguous outcomes are never guessed: a timeout, or the provider refunding but the local record failing, is
shown under **Settings → Payments → Refunds needing review** with what to check. Do not refund again until you
have looked in the provider dashboard. Needs the `refunds.process` permission.

## Secrets

* Stored in the database encrypted with AES-256-GCM, bound to restaurant + provider + mode.
* The key comes from **outside** the database: `INTEGRATION_SECRET_KEY`, or a mounted file named by
  `INTEGRATION_SECRET_KEY_FILE`. If neither is set it is derived from `JWT_SECRET` (set a dedicated
  key before storing live credentials, so rotating the JWT secret never strands them).
* Never returned by any API, never logged, never in audit rows, never sent to the browser or the
  Android app (the app is a thin client of your server; keys exist only on the server).
* `PUBLIC_BASE_URL` (or the first `CORS_ORIGIN`) is used for return and webhook URLs. A
  browser-supplied origin is honoured only if it is in `CORS_ORIGIN`.

### Docker
```yaml
# .env
INTEGRATION_SECRET_KEY=<long random string>      # or
INTEGRATION_SECRET_KEY_FILE=/run/secrets/integration_key
PUBLIC_BASE_URL=https://pos.example.com
```
Mount the secret file into the `backend` service (compose `secrets:` or a bind mount).

### Linux / Windows (.deb, MSIX, installer)
Set the same variables in the backend's environment file (Linux: the systemd `EnvironmentFile`;
Windows: machine environment variables or the service's environment) and restart the backend.
Webhooks need a URL reachable from the internet (Cloudflare Tunnel works).

### Android
The Android app uses your server's settings screens; there is nothing to configure in the app and
no payment secret is ever present on the device. Payment links open in the browser or are scanned
as a QR code.

## Maintaining the catalog

Built-in rows live in `apps/backend/src/payment-gateways/catalog-data.ts` (with the research date
and sources) and are refreshed into the `payment_gateway_catalog` table at start-up. A restaurant admin can add
its own entries (Custom provider). To add a gateway's *behaviour*, write an adapter implementing
`PaymentGatewayAdapter` (`adapters/adapter.ts`), register it in `adapters/registry.ts`, and name it in the
catalog. No other payment code changes.

### Research record (2026-12-10: Mercado Pago, OpenPix and the top-20 catalog; 2026-11-05: the rest)
Selection criteria: hosted checkout/payment-link API usable without handling card data; established
acquirer or aggregator serving merchants in that country per its own docs or regulator; documented
developer API. The order is not a ranking. Vendor docs were read for Razorpay, Stripe and Cashfree;
the others were only checked for country availability. Stripe is not listed for India because its
availability there was limited/invite-only in the sources checked. PhonePe is in the catalog but off
by default (onboarding requirements not confirmed). Square, Adyen, Worldpay and Checkout.com country
availability was not re-verified. Sources are stored on each catalog row and shown in the API.

## Trying it

Use each provider's sandbox: Razorpay/Stripe test keys; Cashfree sandbox keys. Create a bill at the
POS, press *Create payment link* in the checkout panel, pay with the provider's test instrument,
and watch Settings → Payments → Recent online payments show *Paid* with "Test (no real money)".

### Top-20 catalog (2026-12-10)
Countries are the 20 largest economies by nominal GDP: US, CN, DE, JP, IN, GB, FR, IT, CA, BR, RU, KR, AU, MX, ES, ID, NL, TR, SA, CH. Every one has at least two listed providers
(`top20-catalog.spec.ts` keeps it that way). Vendor docs were read for Mercado Pago and OpenPix; the other new rows were
chosen for being widely used local acquirers and have the vendor docs URL as their source, but their country
availability and merchant requirements were **not** independently verified. Mollie and Moyasar were added the same day. **Xendit was deliberately not built**: its API docs could not be read
(callback token and field names unconfirmed) and its Invoice product is marked legacy in favour of Payment Sessions.
**Next adapters worth building**: Square (US, CA, AU, GB, JP), Xendit once its current docs are available, KOMOJU (JP),
iyzico (TR), Toss Payments (KR). China needs a mainland-China business entity; Russia is off by default.
