# OrderRestro 1.51.0

Image update + restart. **No database migrations; no configuration change.** Update straight from 1.50.0. Back up first, as with any update.

- **Five more payment gateways:** Midtrans and Xendit (Indonesia), Square (United States, Canada, Australia, United Kingdom, Japan, Spain, France), KOMOJU (Japan) and YooKassa (Russia, off by default). Indonesia now has two working gateways and Russia has one. China and South Korea still have none.
- **Providers listed but not integrated:** Settings → Payments and `docs/PAYMENT-GATEWAYS.md` now list the catalogued providers that cannot take credentials yet, so you can see what exists in each country. The note is translated into Spanish, French, Italian and Portuguese.
- **Webhook setup:** Midtrans, Xendit and KOMOJU send notifications to a URL you set once on their dashboard; YooKassa and Square notifications are only hints. In every case the payment is read back from the provider before a bill is settled.

**Not verified:** none of the five new adapters has been run against a real provider account. Test with the provider's sandbox or test mode before taking live payments. Midtrans and Xendit take whole rupiah only. Refunds for the new gateways are made in each provider's dashboard.
