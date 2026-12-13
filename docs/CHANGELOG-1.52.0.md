# OrderRestro 1.52.0

Image update + restart. **One additive database migration** (adds `restaurantId` and an index to the audit log and backfills it from each actor's restaurant; no data is removed, and the audit log stays append-only). No configuration change. Update straight from 1.51.0. Back up first, as with any update.

Most of this release comes from contributor zubershk's pull requests, merged with fixes.

## POS and tables
- **Kitchen note per cart line**, **reorder a previous bill** from order detail, and **per-table order history** from the floor plan.
- Product search now matches **SKU and barcode substrings**; the add-items screen shows the bill's customer and items; the payment footer stays pinned above the scroll area.
- **Table-turnover report** gains a revenue column (shown only to roles that can see sales).

## Menu
- The add/edit item dialogs now cover **dietary flags (vegan, Jain, Halal, gluten-free), prep time, calories, spice level, cost price, SKU, barcode and description**.
- Production and manufacturing-batch screens are translated.

## Website orders and the website kit
- Website orders respect the **customer-ordering pause**; reservations are **idempotent** (`Idempotency-Key`); the menu payload carries combo fields.
- Website-kit templates gain **modifier selection** and a **combo picker**, per-visitor rate limits, a cookie `Secure` opt-in, and CI that typechecks and builds both templates.

## Server hardening and speed
- Sync, dashboard-preference and AI chat/execute payloads are **validated with Zod**; AI endpoints are throttled.
- Long lists (menu, customers, inventory documents, coupons, promotions, campaigns, users, roles, delivery, reports) are **capped at 500 rows per request**, so one huge restaurant cannot stall a page.
- Audit-log lists use a new index; table joins, item transfers and combo clean-up on delete issue fewer queries.

## Accessibility
- Icon-only buttons across the interface now have accessible names.

**Not verified:** the 500-row caps mean a list longer than 500 shows only the newest 500 until paging is added to that screen. Run the migration on a copy of a large production database first if your audit log is in the millions of rows.
