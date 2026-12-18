# OrderRestro 1.49.0

Image update + restart. **Five database migrations run automatically; no configuration change.** Update straight from 1.48.1 (or 1.48.0). Four are additive (new columns and tables). One, `customer-phone-key`, also backfills a canonical phone-number key on existing customer records. Back up first, as with any update.

- **Phone-first customer identification at the till:** look up a customer by phone number when taking an order. Guest phone numbers are now stored in a canonical form so the same person matches regardless of formatting.
- **Customers:** merge duplicate profiles for the same person.
- **Checkout:** service charge support.
- **Orders:** transfer items between open bills.
- **Menu:** choice combos where guests pick a quantity within minimum and maximum limits; the contents of nested combos are frozen on the sale record.
- **Simple mode:** a counter flow with print-first bills, a fast kitchen display and a QR scan pass for kiosks.
- **Web image:** `BACKEND_URL` can be set at runtime (introduced in 1.48.1).
- **Branding:** "Nodedr Infotech" wording removed; contact links point to raktimranjit.com.
- **Security and dependencies:** `minimatch` override bumped to ^11.0.10 (proto-key cache bypass advisory).
- **Website kit:** restaurant and cafe site templates, provisioning scripts and a connectivity checker (not part of the app images).
