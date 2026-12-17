# OrderRestro 1.53.0

Image update + restart. **No database migrations; no configuration change.** Update straight from 1.52.0. Back up first, as with any update.

Several of these fixes come from contributor zubershk's pull requests, merged with fixes.

## Inventory
- **Edit and delete stock items.** Each item on the Inventory page now has an **Edit** button for its name, SKU, category, kind, **storage location**, **unit of measurement**, reorder and par levels, waste-approval quantity, unit conversions, **cost per unit** and active state, plus a **Delete** button with a confirmation.
- Renaming an item to a name already used in the branch gives a clear error. Changing the unit relabels the existing quantity and does not convert it, and the dialog says so.
- An item used in a recipe, or with stock history, purchases, production or allergen records, cannot be deleted. The app tells you to remove it from the recipes or deactivate it instead.

## Fixes
- **Update bodies are validated** for menu items, menu categories, stations and suppliers. The update schemas carry no defaults, so editing one field never resets the others (for example `isActive`, `isVeg`, tax rate or allergens).
- The dashboard home KPIs and revenue charts show the **restaurant's currency**.
- The unauthenticated public menu, session and status endpoints are **rate limited** (60 per minute per client).
- Lists of modifier groups, display terminals and adverts, NFC tags, reservations, and staff and integration API keys are **capped at 500 rows** per request.
- The AI assistant's icon-only buttons have translated accessible names.

## Phone app
- 1.53.0/1.53.1: order again, a menu-first sell screen, a tidier cart, and the top message no longer blocks taps on sheet buttons. Ships separately through Play.

## Project
- CI: Dependabot configuration added; the e2e job now fails when every test is skipped; printer e2e tests poll instead of sleeping.

**Not verified:** the Edit and Delete dialog was checked by typecheck and unit tests only, not clicked through in a browser against a live database. The 500-row caps mean a list longer than 500 shows only the first 500 until paging is added to that screen.
