# OrderRestro 1.52.0

Image update + restart. **One additive database migration** (adds `restaurantId` and an index to the audit log and backfills it from each actor's restaurant; no data is removed and the audit log stays append-only). No configuration change. Update straight from 1.51.0. Back up first, as with any update.

Most of this release comes from contributor zubershk's pull requests, merged with fixes.

## POS and tables
- **Kitchen note per cart line**, **reorder a previous bill** from order detail, and **per-table order history** from the floor plan.

## Menu
- The add/edit item dialogs now cover **dietary flags (vegan, Jain, Halal, gluten-free), prep time, calories, spice level, cost price, SKU and barcode**.
- Production and manufacturing-batch screens are translated.

## Website orders and the website kit
- Website orders respect the **customer-ordering pause**.
- Website-kit templates gain **modifier selection** (restaurant and cafe) and a **combo picker** (restaurant), per-visitor rate limits on order and reservation routes, and a cookie `Secure` opt-in.

## Server hardening and speed
- Sync, dashboard-preference and AI chat/execute payloads are **validated with Zod**; AI endpoints are throttled.
- More long lists are **capped at 500 rows per request**: menu categories, stations, courses and items; ingredients, suppliers, stock locations, equipment and recipes; users, roles and departments; delivery zones and drivers; report schedules, devices and webhooks; marketing promotions and campaigns (and the campaign audience query).
- The audit log has a new index; table joins, item transfers and combo clean-up on delete issue fewer queries.

## Accessibility
- Icon-only buttons in the combo dialog, floor-plan rename, roles and staff screens now have accessible names.

**Not verified:** a list longer than 500 rows shows only the first 500 until paging is added to that screen. If your audit log has millions of rows, run the migration on a copy first. The website-kit modifier and combo flows were merged with passing CI but not tried against a live restaurant site.
