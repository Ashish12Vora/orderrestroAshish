# OrderRestro 1.48.0

Image update + restart. **Eight additive database migrations (run automatically); no configuration change.** Update straight from 1.47.8. Nothing is removed or renamed in the database.

- **Kitchen courses:** order lines can be assigned to a course; later courses are held automatically until fired. Restaurants that do not configure courses see no change.
- **Reservations:** guests get a confirmation and a reminder email, with a cancel link. Staff get reminders for reservations starting within 24 hours. Branch email toggles and reminder lead time are in settings. Deposits can be recorded manually, refunded, and applied to the bill. Booking dialog suggests existing guests by phone.
- **POS:** menu items can be sold by weight, priced per kg on the server. Gross and tare weights are captured for weighed lines. Seat numbers and allergy notes per diner go through to the kitchen, with quick entry on direct-add cart lines. Takeaway orders take customer fields, an optional delivery pincode, and a schedule toggle. Customer search matches digit-only terms.
- **Kiosk and QR ordering:** a weight prompt for sell-by-weight items; weighed fields carry through the basket and the order. The button spinner no longer breaks layout while loading.
- **Stock:** weighed-line deductions scale by the recorded grams. New report compares actual against theoretical usage between stock counts.
- **Printing:** USB thermal printers on Windows print through the spooler, with the printer name configurable. Printer messages are translated.
- **Bills and receipts:** the delivery address is printed.
- **Languages:** language picker with the 20 most spoken languages.
- **Fixes:** diner assignment key collisions are guarded and seat numbers validated; screen-reader label on the POS customer remove button; feature checklist corrected.
- **Security and dependencies:** `unzipper` overridden to a patched release (GHSA-2756-j7rr-9464); `minimatch` bumped in the mobile app's dev dependencies.
