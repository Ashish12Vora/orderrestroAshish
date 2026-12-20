# OrderRestro 1.55.1

Image update + restart. **No database changes.** Update straight from 1.54.1.

1.55.0 was tagged and published but superseded before any install used it (the embed header lacked the page's script nonce, which the CSP regression test caught). Use 1.55.1.

From a partner's hands-on test:

- **Add a branch.** Branch switcher → *Add branch* (needs Manage Settings). The new branch inherits country and tax setup; optionally copy the menu (categories and plain items; combos, weighed items, modifiers, stations and recipes are not copied). `POST /api/v1/branches`.
- **Availability by branch.** Menu page → *Availability by branch* (two or more branches): each item once, with an on/off switch and price per branch. `GET /api/v1/menu/branch-availability`.
- **Split payment hint.** On a $10 bill split between two, after the first $5 the panel now says "Last guest owes $5.00" instead of re-splitting the remaining $5 into $2.50 each.
- **Kiosk starting language.** Settings → Customer kiosk → *Starting language* adds `?lang=` to the kiosk address and QR.
- **Embed the ordering page.** Set `EMBED_ALLOWED_ORIGINS` (exact origins, comma separated) on the web container to let those sites show `/order/<token>` in an iframe. Default is nobody; every other page stays unframeable. See `docs/EMBED-AND-SHARE-MENU.md`.

New Spanish, French, Italian and Portuguese labels are model-written and not reviewed by a native speaker.
