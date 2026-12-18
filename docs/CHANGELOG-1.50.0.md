# OrderRestro 1.50.0

Image update + restart. **Two additive database migrations run automatically; no configuration change.** Update straight from 1.49.0. Back up first, as with any update.

- **Payment gateways by country:** a catalog of researched providers for the 20 largest economies, with the provider list and the saved credentials enforced on the server by country (a gateway must be listed for the branch's country and the restaurant currency must be supported). Working adapters: Razorpay and Cashfree (India), Stripe (13 countries), Mercado Pago (Brazil, Mexico, Argentina, Chile, Colombia, Peru, Uruguay), OpenPix (Brazil), Mollie (Netherlands, Germany, France, Italy, Spain, United Kingdom), Moyasar (Saudi Arabia), iyzico (Türkiye). Other providers are listed for reference only and never take credentials.
- **Local payment QR codes:** UPI (India), Pix (Brazil), SEPA/EPC (Europe) and QRIS (Indonesia) on the POS checkout and customer display. The cashier still marks the bill paid.
- **Reservations:** booking creation is idempotent; a retried request returns the original booking instead of a second one.
- **Interface:** modernized theme, dashboard, inventory, reports and settings pages; the bill can be loaded into POS to add items; checkout panel scrolls at every window size.
- **Lists and limits:** customer, coupon, gift card, waste, goods receipt, purchase, supplier invoice and quotation lists are capped at 500 rows.
- **Reports:** revenue column in the table-turnover report (visible with the sales view permission).
- **Menu:** description field in the add and edit item dialogs.
- **Website kit:** menu payload includes combo fields, descriptions, allergens and dietary fields; stricter route guards.
- **Accessibility:** accessible names on icon buttons.

**Not verified:** the Mercado Pago, OpenPix, Mollie, Moyasar and iyzico adapters have not been run against real provider accounts. Test with the provider's sandbox before taking live payments. Mercado Pago, OpenPix, Mollie and Moyasar webhooks are treated as hints and the payment is always re-read from the provider.
