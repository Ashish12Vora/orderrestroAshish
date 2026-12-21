# Greece myDATA

Status: **implemented, not certified, never run against AADE.** There was no myDATA test account when this was written, so the XML and the response reading follow AADE's published description and are checked only by unit tests.

## What it does

A branch whose country is **Greece (GR)** can report to AADE's myDATA REST API:

- every fully paid sale becomes a retail sales receipt (type 11.1);
- every refund becomes a retail credit note (type 11.4), tied to the original receipt's mark;
- documents are queued inside the same database transaction as the sale and sent in the background (every minute, with growing delays, up to 20 attempts).

A sale is never blocked by myDATA. A document that cannot be built (for example a menu item with a VAT rate that has no category) is stored as **Rejected** with the reason, so the gap is visible in Settings → myDATA.

## What it does not do

- It does not replace a certified fiscal device or fiscal service provider where Greek law requires one. Ask the accountant whether the business needs one.
- It sends retail documents only (no invoices to named customers, no cancellation calls yet).
- The AADE QR code is stored but not yet printed on receipts.
- It has not been validated against AADE's schema.

## Setup (all in Settings → myDATA, no env files)

1. Set the branch country to Greece and enter the branch VAT number (AFM, 9 digits; an `EL`/`GR` prefix is ignored) under General.
2. Register for myDATA and note the user id and subscription key.
3. Open Settings → myDATA, enter the user id and key (the key is stored AES-256-GCM encrypted and is never shown again), the establishment number and the series.
4. Check the VAT category table. Defaults: 24% → 1, 13% → 2, 6% → 3, 17% → 4, 9% → 5, 4% → 6. Edit, add or remove rows. A rate that is not in the table is rejected, never guessed. Zero-rated and exempt sales need a category and exemption reason decided with the accountant.
5. Leave the environment on **Test** and run sales first. Switch to Production only after AADE accepted test documents.

Currency and tax rates come from the restaurant and the items. The optional `MYDATA_KEY` environment variable replaces the secret used to encrypt the subscription key (default: the app's `JWT_SECRET`).

## Before relying on it

Run it against the myDATA development environment and fix whatever AADE rejects, then have the accountant confirm the document types, classifications and payment methods fit the business.
