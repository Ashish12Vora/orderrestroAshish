# Feature Checklist

Cross-referenced against the actual codebase (`apps/backend`, `apps/web`,
`apps/backend/prisma/schema.prisma`) as of 2026-12-10, not just roadmap
prose. This is the exhaustive taxonomy version of `ROADMAP.md` (which
tracks the same ground phase-by-phase, engineering-oriented) — organized
here by product category for public/roadmap use. Where a feature is
partially built, the note says what's missing.

## 🧾 Core POS / Billing

| Feature | Status | Note |
|---|---|---|
| Fast touch-friendly billing screen | Shipped | POS page, product grid + cart |
| Product/category grid | Shipped | Category tabs + search |
| Product search | Shipped | |
| Barcode scanning | Shipped | Keyboard-wedge scanner in POS (`lib/pos-scan.ts`): fast-burst code + Enter adds the matching menu item |
| SKU support | Partial | Field on MenuItem (API/import/POS scan); dashboard inputs pending |
| Variants/sizes | Planned | No variant model on MenuItem |
| Add-ons/modifiers | Shipped | Modifier groups + modifiers, min/max, defaults |
| Combo/bundle products | Shipped | `ComboComponent`, combo builder UI; customer-choice combos with per-component quantities between a min/max total, snapshotted per line |
| Item notes | Partial | Per-item `kitchenNote` on OrderItem (backend + KOT print); POS cart note input not yet wired |
| Special cooking instructions | Partial | Per-item `kitchenNote` exists (schema, sale, KOT print); KOT-level notes also exist |
| Quantity adjustment | Shipped | Cart qty stepper |
| Hold/resume order | Partial | Per-table unsent carts persist as device-local drafts (`pos-drafts`); no server-side hold state shared across terminals |
| Save draft orders | Partial | Device-local per-table drafts; not server-persisted |
| Open orders | Shipped | Order status OPEN, visible on table/dashboard |
| Split bill | Shipped | Real split via `POST /orders/:id/split` + Split bill dialog; items move to a new bill |
| Merge bills | Shipped | `mergeOrders()` |
| Transfer items between bills | Shipped | Move lines between open bills, seat/allergy and course aware (#291) |
| Transfer table | Shipped | Move an open bill to a free table from Edit bill; both tables' status updated, tickets kept |
| Merge tables | Shipped | Bill-merge across tables |
| Reorder previous items | Planned | |
| Repeat last order | Planned | |
| Cancel item | Shipped | Remove a line (reason required, audited) or lower its quantity on an open bill while the kitchen has not started it |
| Void order | Shipped | Pre-payment: Cancel order (reason, audited, releases table + KDS tickets; `orders.cancel`). Post-payment: Refund |
| Edit bill | Shipped | Open bills only (quantities, lines, table, guest/note); paid bills are never edited in place - refund instead |
| Refund | Shipped | Capped at refundable remainder |
| Partial refund | Shipped | |
| Exchange | Planned | |
| Complimentary items | Planned | |
| Discount by item | Planned | Discounts are order-level only |
| Discount by order | Shipped | %/flat |
| Percentage discount | Shipped | |
| Fixed discount | Shipped | |
| Coupon codes | Shipped | Code applied at checkout (`discounts.apply`); preview endpoint shows the real amount due before paying |
| Tax calculation | Shipped | GST/VAT backed out of inclusive price, server-authoritative |
| Service charge | Shipped | Percent/flat branch settings, snapshotted per bill; on bill, receipt, fiscal and integration paths (#282) |
| Tips | Shipped | Added on discounted subtotal, not taxed |
| Rounding | Shipped | `round2` discipline throughout |
| Multiple payment methods | Shipped | Cash/card/UPI/wallet/bank transfer |
| Split payment | Shipped | Multiple part payments per bill (mixed methods) with balance-due tracking |
| Cash + card / Cash + UPI / Card + UPI | Shipped | Part payments record each method separately |
| Multi-currency checkout | Planned | Each restaurant uses one billing currency, confirmed at signup and editable in Settings |
| Customer-facing display | Shipped | `/customer-display` second-screen cart mirror, linked from the POS header |
| Receipt printing | Shipped | Self-printing HTML receipt via browser dialog |
| Digital receipt | Shipped | Guest-facing `/bill/[token]` page opened from a QR/link on the bill or receipt screen (`POST /orders/:id/bill-share`, `GET /v1/public/bill/:token`); signed token expires in 2h, carries the cashier's on-screen discount/tip, no printer or guest login |
| WhatsApp / SMS / Email receipt | Planned | No messaging integration in codebase |

## 🪑 Restaurant Table Management

| Feature | Status | Note |
|---|---|---|
| Restaurant floor map | Shipped | Spatial tile layout (posX/posY) |
| Multiple floors | Shipped | `Floor` model |
| Multiple sections | Partial | Floors serve this role; no separate indoor/outdoor tag |
| Indoor/outdoor seating | Planned | |
| Table shapes | Shipped | square/round/rect, now rendered as real shape-aware SVG icons (2026-08-14) |
| Table capacity | Shipped | |
| Table status (Available/Occupied/Reserved/Cleaning/Out of service) | Shipped | Full enum, color-coded |
| Table timer | Shipped | `ElapsedTimer` on occupied table tiles (`components/tables/elapsed-timer.tsx`) |
| Guest count | Shipped | Via reservation/waitlist party size |
| Server assignment | Shipped | `assignedWaiterId` on Table |
| Table merge | Shipped | |
| Table split | Planned | |
| Table transfer | Planned | |
| Move customer | Planned | |
| Table reservation | Shipped | Full status lifecycle |
| Waitlist | Shipped | Panel on Tables page |
| Estimated waiting time | Shipped | Quoted wait field |
| Table history | Planned | No per-table order history view |
| Table QR code | Shipped | Rotatable opaque token |
| QR ordering | Shipped | Scan-to-order with table sessions, modifiers/combos/weights, waiter/bill requests; payment per branch pay-intent |
| Table-specific orders | Shipped | |
| Drag-and-drop floor designer | Partial | Coordinates exist and render; no drag UI to reposition (backend PATCH exists, unused) |
| Multiple restaurant areas | Partial | Same as sections above |
| Color-coded table states | Shipped | |
| Live kitchen/order status | Shipped | Via KDS Socket.IO |
| Table revenue | Planned | |
| Average table time | Planned | |
| Table turnover | Planned | |
| Revenue per seat | Planned | |

## 🍽️ Menu Management

| Feature | Status | Note |
|---|---|---|
| Categories / Subcategories | Partial | Categories yes; no subcategory nesting |
| Products | Shipped | |
| Variants | Planned | |
| Add-ons / Modifier groups | Shipped | With price adjustment |
| Modifier pricing | Shipped | |
| Combo meals / Meal deals | Shipped | |
| Recipe mapping | Shipped | `RecipeIngredient` |
| Product images | Shipped | Photo upload on menu items |
| Product descriptions | Shipped | |
| Ingredients | Shipped | |
| Allergens | Shipped | `allergens String[]` on MenuItem |
| Dietary tags (Veg/Vegan/Jain/Gluten-free) | Partial | isVeg/isVegan/isJain/isHalal/isGlutenFree + spiceLevel in schema/API/import; dashboard switches pending |
| Spicy level | Shipped | |
| Preparation time | Partial | prepTimeMinutes in schema/API/import; dashboard inputs pending |
| Printer routing / Kitchen station routing | Shipped | `KitchenStation`, KOT split by station |
| Time-based menu (breakfast/lunch/etc.) | Planned | `availableFrom`/`availableTo` is a daily window only, no named menu sets |
| Seasonal / holiday menu | Planned | |
| Happy hour | Planned | |
| Menu availability | Shipped | Per-item time window + toggle |
| Location-specific menu | Planned | Menu is restaurant-wide, not per-branch |
| Channel-specific pricing | Planned | |
| Dynamic pricing | Planned | |

## 👨‍🍳 KDS — Kitchen Display System

| Feature | Status | Note |
|---|---|---|
| Kitchen order screen | Shipped | |
| Order queue / status columns (New/Preparing/Ready/Completed/Cancelled) | Shipped | Status-based columns, not per-station columns |
| Priority orders | Shipped | Star toggle |
| Order timers / prep timers | Shipped | Elapsed-time, warning ring past 15 min |
| Color-coded urgency | Shipped | |
| Sound notifications | Shipped | Chime + toast on every new ticket, muted per-device from Settings > Notifications |
| Item-level status | Shipped | Per-KOT-item status (New/Accepted/Preparing/Ready/Served); started lines lock editing |
| Order-level status | Shipped | |
| Kitchen stations | Shipped | |
| Bump order | Shipped | Status-advance button |
| Recall order | Planned | |
| Delay reason / item unavailable | Planned | |
| Kitchen notes | Shipped | Per-KOT |
| Auto-routing by station | Shipped | |
| Parallel preparation | Shipped | Independent per-station KOTs |
| Course management / fire-hold | Shipped | Courses with later courses HELD until fired (#236/#254) |
| Expediter screen | Planned | |
| Average preparation time | Shipped | Per-station widget |
| Station workload | Planned | |
| SLA / late-order alerts | Partial | Visual 15-min warning ring only, no push alert |
| Rush mode / order throttling | Planned | |

## 🖥️ Self-Service Kiosk

| Feature | Status | Note |
|---|---|---|
| Customer-facing kiosk route (`/kiosk/<token>`) | Shipped | Public, token-gated, menu + basket only; Spanish by default, with English, Brazilian Portuguese and Italian available; see [`docs/KIOSK-AND-KDS.md`](./docs/KIOSK-AND-KDS.md) |
| Order flow: start → eat here / take away → menu & search → options → basket → review → submit once → order number | Shipped | Server recomputes prices/modifiers/tax; idempotent submit; no personal data collected |
| Kitchen display per station + kiosk orders in realtime | Shipped | KDS station picker (remembered per device) |
| Kiosk payment | Planned | Kiosk orders are created unpaid; payment is taken at the counter |
| 80 mm ticket / QR scanner | Partial | Browser print dialog and USB-HID keyboard-wedge scanner paths only; **not verified on the real hardware** — see doc |
| Offline / queued kiosk orders | Not supported | The kiosk needs a live connection and never queues orders locally |

## 📱 QR / Table Ordering

| Feature | Status | Note |
|---|---|---|
| Table QR / scan & order | Shipped | Per-table QR opens guest ordering with table sessions; orders flow to POS/KDS |
| Digital menu (customer view) | Shipped | `/order/[qrToken]` public route |
| Customer ordering, add modifiers, pay, split, tip via QR | Partial | Ordering with modifiers/combos/weights shipped; payment follows branch pay-intent; split/tip remain staff-side |
| Call waiter / request bill/water/assistance | Shipped | Table requests surface on the floor plan |
| Reorder | Planned | |
| No-app ordering | Shipped | Web-based, no app needed |
| WhatsApp ordering | Planned | |
| QR-specific / table-specific / dynamic QR | Shipped | Per-table opaque token, rotatable |
| Personalized recommendations | Planned | |

## 📦 Inventory Management

| Feature | Status | Note |
|---|---|---|
| Stock tracking (ingredient + product) | Shipped | Ingredient-based |
| Stock adjustment | Shipped | Ledgered |
| Stock transfer (branch-to-branch) | Planned | Deferred to multi-branch phase |
| Stock count / stocktake | Shipped | Via adjustments |
| Low-stock alerts | Shipped | Badge + endpoint, no push/email |
| Out-of-stock alerts | Partial | Same as above |
| Expiry tracking | Shipped | Per-batch, captured not alerted |
| Batch/lot tracking | Shipped | |
| Waste / spoilage / damaged stock tracking | Shipped | Reason-coded, FIFO-priced |
| Stock consumption | Shipped | Via recipe deduction |
| Recipe-based inventory deduction | Shipped | FIFO, auto on checkout, combos expand recursively (choice picks + frozen snapshots) |
| Theoretical vs actual consumption | Shipped | Sales-based theoretical usage from `recipeVersion` snapshots; actual-vs-theoretical reconciliation between stock counts (#235/#250) |
| Yield calculation | Partial | Production variance reports yield % per batch; no recipe yield field |
| Wastage % | Partial | Waste is reason-coded ledger data; aggregate wastage-% reporting still pending |
| Food cost | Shipped | Live recipe costing |
| Portion control | Planned | |
| Production batches / prep inventory | Planned | |

## 🧪 Recipe / Food Cost Management

| Feature | Status | Note |
|---|---|---|
| Recipe builder (ingredients, quantities, units) | Shipped | |
| Yield / portion size | Planned | |
| Recipe cost / ingredient cost | Shipped | Weighted-average, recomputed on every GRN |
| Food cost % / gross margin | Partial | Per-item cost/margin in the manufacturing batch dialog; no standalone margin report |
| Recipe versioning / history | Shipped | `recipeVersion` snapshotted on OrderItem at sale; theoretical reports pin to it (#235) |
| Automatic food-cost calculation | Shipped | Snapshotted onto MenuItem.costPrice |
| Menu engineering / contribution margin | Planned | |
| Recommended selling price | Planned | |

## 🛒 Purchasing & Suppliers

| Feature | Status | Note |
|---|---|---|
| Supplier management | Shipped | |
| Purchase orders | Shipped | Draft→sent→partially received→received/cancelled |
| Purchase invoices | Shipped | Vendor invoices, linkable to a PO/GRN, own status lifecycle (2026-08-14) |
| Goods received (GRN) | Shipped | Linked or unlinked to PO |
| Purchase returns | Planned | |
| Supplier payments/credits | Shipped | Partial payments, overpayment guard, auto UNPAID→PARTIALLY_PAID→PAID (2026-08-14) |
| Supplier price history | Partial | Quotation history per supplier exists; no price-trend report yet |
| Purchase history | Shipped | Via PO records |
| Reorder levels | Shipped | Per-ingredient |
| Automatic reorder suggestions | Planned | |
| Vendor quotations | Shipped | Multi-supplier quotes + a cheapest-first comparison endpoint (2026-08-14) |
| Purchase requests | Shipped | Staff-raised, DRAFT→PENDING_APPROVAL→APPROVED/REJECTED (2026-08-14) |
| Supplier performance | Shipped | On-time delivery rate, avg lead time, total spend — computed on demand (2026-08-14) |
| Price variance | Shipped | `price-variance` service + procurement endpoints (standards vs costed) |

## 🚚 Delivery Management

| Feature | Status | Note |
|---|---|---|
| Delivery zones, riders, tracking | Shipped | Delivery module: zones, rider assignment + status lifecycle, shareable tracking links; marketplace integrations still planned (#195) |

## 📦 Takeaway / Pickup

| Feature | Status | Note |
|---|---|---|
| Takeaway order type | Shipped | POS supports dine-in + takeaway |
| Scheduled pickup, pickup time, notifications, curbside | Partial | Scheduled orders fire at their time (`scheduledFor`); pickup notifications/curbside still planned |

## 👤 Customer CRM

| Feature | Status | Note |
|---|---|---|
| Customer profiles (name/phone/email/birthday/etc.) | Shipped | Plus address/anniversary/allergies/notes |
| Order history | Shipped | Per-customer profile page |
| Favorite products / avg order value / visit frequency | Planned | Not computed/displayed |
| Customer notes | Shipped | |
| Loyalty points | Shipped | Fixed earn/redeem rate, not per-restaurant configurable |
| Memberships / tiered loyalty / VIP | Planned | Points ledger only, no tiers |
| Rewards / cashback | Partial | Points-as-discount only |
| Coupons | Shipped | Checkout coupon codes (see Core POS) |
| Referral program | Planned | |
| Birthday offers | Planned | Birthday field captured, no automation |
| Customer segmentation / RFM / churn / CLV | Planned | |
| Automated campaigns | Planned | |

## 🎟️ Discounts & Promotions

| Feature | Status | Note |
|---|---|---|
| Percentage / flat discount | Shipped | Order-level |
| Item / category discount | Planned | |
| Coupons / promo codes | Planned | |
| Buy 1 Get 1 / Buy 2 Get 1 | Planned | |
| Happy hour / happy-day pricing | Planned | |
| First-order / loyalty / employee / membership discount | Planned | |
| Time-based / weather-based / customer-specific promotions | Planned | |
| Automated campaigns | Planned | |
| Minimum-spend / bundle / conditional discounts | Planned | |

## 💳 Payments

| Feature | Status | Note |
|---|---|---|
| Cash / Card / UPI / Wallet / Bank transfer | Shipped | `PaymentMethod` enum |
| QR payment | Partial | QR schemes (UPI/Pix/SEPA/QRIS) per currency; live collection where a gateway is configured |
| Payment gateway integration | Partial | Gateway adapters in the payment-gateways module; card-terminal integration still planned |
| Card terminal integration | Planned | |
| Split payment / partial / advance payment | Shipped | Part payments with mixed methods and balance due (see Core POS) |
| Refund / payment reversal | Shipped | |
| Payment reconciliation | Planned | |
| Automatic payment confirmation | Planned | |

## 👨‍💼 Staff Management

| Feature | Status | Note |
|---|---|---|
| Staff accounts | Shipped | |
| Roles (Owner/Manager/Cashier/Waiter/Kitchen/etc.) | Shipped | 11 seeded roles |
| Permissions | Shipped | Granular, individually toggleable per role |
| PIN login | Shipped | `POST /auth/pin-login` |
| Password login | Shipped | |
| Biometric login | Planned | |
| Role-based / permission-level access | Shipped | |
| Manager approval (void/discount/refund) | Planned | No approval-gate workflow, only permission checks |
| Login/logout tracking | Partial | Session exists; no explicit login-history log beyond AuditLog |
| Shift tracking, sales/orders/discounts/voids/refunds per employee | Planned | Not aggregated in reports yet |

## 💰 Cash Drawer Management

| Feature | Status | Note |
|---|---|---|
| Everything in this category | Planned | No shift open/close, cash reconciliation model in schema |

## 📊 Analytics & Reports

| Feature | Status | Note |
|---|---|---|
| Daily sales, today's revenue/orders | Shipped | Dashboard `GET /dashboard/summary`, `/trends` |
| Sales by hour/day/category/product/employee/payment method | Shipped | Reports catalog: peak-hours, sales-daily, sales-by-category, sales-by-item, staff-sales, payment-methods |
| Restaurant KPIs (AOV, covers, table turnover, food cost %, etc.) | Partial | Table-turnover and food-cost reports shipped; broader KPI set partial |
| Full reports catalog, exports (CSV/PDF/Excel), scheduled email | Shipped | Reports catalog with CSV/XLSX/PDF export and scheduled email delivery |
| Sales forecasting / AI recommendations / anomaly detection | Planned | |

## 📈 Owner Dashboard

| Feature | Status | Note |
|---|---|---|
| One-screen sales/orders summary | Shipped | Dashboard v1: revenue, orders, table status, kitchen queue, recent transactions |
| "What needs attention" alert feed | Planned | No proactive alert/anomaly feed |
| Real-time refresh | Partial | 15s polling, not yet on the realtime gateway (KDS/Tables are) |

## 🏪 Multi-Outlet Management

| Feature | Status | Note |
|---|---|---|
| Multiple restaurants / branches (schema) | Shipped | `Restaurant` → `Branch`, already multi-tenant by design |
| Branch switcher (UI) | Shipped | Sidebar branch switcher |
| Central dashboard / consolidated reports across branches | Planned | Dashboard is per-branch only today |
| Branch-specific menus/pricing | Planned | |
| Central inventory / stock transfers | Planned | Deferred to Phase 6 |
| Franchise management, HQ controls, benchmarking | Planned | |

## 🖨️ Hardware / Device Management

| Feature | Status | Note |
|---|---|---|
| Receipt printer (browser print) | Shipped | HTML receipt via print dialog |
| Direct USB/ESC-POS printer | Shipped | Ported from nodedr-pos (kernel usblp + libusb fallback), diagnostics + test-print in Settings (2026-08-14). Not verified on real hardware |
| Network (TCP/9100) ESC/POS printer | Shipped | Per-branch address; verified against a local TCP listener only, not a physical printer. Server must be able to reach the printer |
| Kitchen ticket thermal print | Shipped | Per ticket, once-only (409 on repeat), REPRINT-stamped copies, test ticket; see docs/PERMISSIONS-STOCK-PRINTING.md |
| Label printers, weighing scales, payment terminals | Planned | Kitchen printers: see the thermal rows above |
| Barcode scanners | Planned | |
| Customer displays, kiosks, tablets as POS terminals | Planned | |
| Device registration/health/remote config | Planned | |

## 🌐 Offline-First POS

| Feature | Status | Note |
|---|---|---|
| Single-branch runs fully on local LAN with zero internet dependency | Shipped | Full Docker Compose stack (Postgres+backend+web) on one server, by construction |
| Client continues working while disconnected from its own local server (true offline writer + conflict resolution) | Planned | Explicitly out of scope per `ARCHITECTURE.md` — not attempted, not silently dropped |
| Offline payments, local printing, offline KDS/kiosk | Shipped/Planned mix | Local-network operation covers most of this; no client-side offline cache |
| Sync status / connection indicator | Planned | |

## 🔄 Sync Engine

| Feature | Status | Note |
|---|---|---|
| Branch-level sync agent to a central aggregation instance | Planned | Designed in `ARCHITECTURE.md`, not built — Phase 6 |
| Local-first data, retry queue, conflict resolution, idempotency | Planned | |

## 🔐 Security

| Feature | Status | Note |
|---|---|---|
| RBAC | Shipped | Granular per-permission, per-role |
| PIN authentication | Shipped | |
| 2FA | Shipped | TOTP setup/enable/disable/reset endpoints + Settings UI |
| Session timeout | Shipped | JWT expiry |
| Audit logs | Shipped | `AuditLog` model exists and is written to |
| Device authorization / IP restrictions / login history | Planned | |
| Data encryption at rest | Planned | Relies on Postgres/host-level, no app-level field encryption |
| Backup / restore / export / delete policies | Shipped | Backup status/config/schedule/restore/export endpoints + Settings; retention/deletion policies per deployment |

## 📋 Reservations & Waitlist

| Feature | Status | Note |
|---|---|---|
| Table reservations (full lifecycle) | Shipped | reserved→confirmed→arrived→completed/cancelled/no_show |
| Guest count, notes, confirmation, cancellation, no-show | Shipped | |
| Waitlist + estimated wait | Shipped | |
| SMS/WhatsApp notification | Partial | Email confirmation/reminders shipped (#251/#247); SMS/WhatsApp channels still planned |
| Table assignment | Shipped | |
| Reservation deposit | Shipped | Manual deposit payments, refunds and bill application (#252) |
| No-show fee / automatic table allocation / forecasting | Planned | |

## 📣 Marketing

| Feature | Status | Note |
|---|---|---|
| Campaigns, discounts, messaging | Partial | Marketing/discounts module (discounts + campaigns); messaging channels still planned |

## 🧾 Accounting

| Feature | Status | Note |
|---|---|---|
| Ledger, P&L, reconciliation | Shipped | Accounting module: ledger journal, P&L, GST report, reconciliation, petty cash |

## 🇮🇳 India-Specific Features

| Feature | Status | Note |
|---|---|---|
| GST-inclusive pricing (CGST/SGST backed out correctly) | Shipped | Verified numerically, see docs/decisions ADR in nodedr-ecommerce-template |
| UPI as a payment method | Shipped | Recorded as a payment method, no live UPI QR collection |
| Indian currency (INR) | Shipped | Signup suggests INR for India. Older registration clients that omit regional settings retain INR as their default. |
| Dynamic UPI QR, IGST, HSN/SAC, FSSAI, WhatsApp receipts/ordering, Tally/Razorpay/PhonePe/BharatPe, Swiggy/Zomato integration | Planned | None integrated |

## 🤖 AI Features

| Feature | Status | Note |
|---|---|---|
| AI assistant | Partial | Staff AI assistant chat (`/api/v1/ai/chat` + assistant UI); no autonomous agents or forecasting |

## 🔥 Advanced "Enterprise POS" Features

| Feature | Status | Note |
|---|---|---|
| Multi-location (schema-level) | Shipped | `Restaurant`→`Branch` from day one, not bolted on |
| Multi-brand, multi-language, multi-currency | Partial | The staff dashboard supports English, Spanish, French, Italian and Brazilian Portuguese. Prices use the restaurant's configured currency. |
| API / Swagger docs | Shipped | Versioned REST (`/api/v1`), Swagger at `/api/docs` |
| Webhooks, developer portal, app marketplace | Planned | |
| Advanced audit logs | Partial | AuditLog model exists; no dedicated UI/report over it yet |
| GraphQL | Planned | Explicitly deferred, additive-alongside-REST per ROADMAP Phase 8 |
| Custom reports/workflows/fields, automation engine, BI dashboards | Planned | |

---

## Summary

Rough counts across all 29 categories (line-item granularity, not
category granularity), re-audited 2026-12-12 against the codebase:
**155 Shipped, 31 Partial, 83 Planned**
out of 269 line items in the pasted taxonomy.

**Closest to complete (of the 10 core modules):**
1. **Tables / Floor Plan** — full status lifecycle, reservations, waitlist, QR tokens, shape-aware icons; missing mainly the drag-to-reposition designer UI and revenue-per-seat analytics (turnover reporting exists).
2. **Purchasing** — core PO/GRN/supplier flow plus the full procurement-depth layer (quotations with price comparison, purchase requests, vendor invoices with payment tracking, supplier performance) shipped 2026-08-14; missing purchase returns, price-variance, and automatic reorder suggestions.
3. **Kitchen / KDS** — status columns, timers, priority, stations, performance widget, sound alerts all real; missing per-station column view, expediter screen.
4. **POS / Billing** — correct India tax model, discounts, tips, refunds, combos, merge, split bills and split payments (multiple tenders at checkout), and now direct-USB thermal printing alongside browser print; missing item-level discounts/notes, hold/draft orders, digital/WhatsApp receipts.
5. **Inventory** — genuinely deep (weighted-average costing, FIFO waste, batch/expiry, auto-deduction); missing yield/wastage-% reporting.

**Furthest from complete:**
1. **Analytics** — summary/trend widgets and variance/theoretical reports exist; the full KPI breakdown catalog and scheduled exports are still unbuilt.
2. **Payments** — methods and gateway adapters exist, but card-terminal integration and per-provider live collection are still pending.
3. **Customers/Loyalty** — points ledger, coupons and referrals exist; tiers, segmentation, and campaigns are still missing.
4. **Menu / Recipes** — solid (modifiers, combos, allergens, recipe costing, versioning); missing variants, time-based/seasonal menu sets, per-branch menus, and prep-time fields.
5. **Food safety** — allergen modelling exists; HACCP records, cleaning schedules, batch traceability UI, and incident workflows are roadmap items (#205–#210).

Entirely unbuilt as a standalone category: **Cash Drawer Management**
(shift open/close + reconciliation). Delivery, Marketing, Accounting,
AI assistant, and Self-Service Kiosk now have shipped modules with
depth varying by sub-feature (see their sections above).
