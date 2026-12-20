# Plan: MCP coverage first, then bring-your-own-token "Ask AI", and edition tiers

Status: **proposal for discussion.** Nothing in sections 2 and 3 is built. Section 1 is measured from the code at 1.55.1 (+3 inventory tools).

## 1. Where MCP coverage stands

The MCP server exposes **67 tools** (64 before the read-only stock tools added with this document). The REST API has about **560 routes** in 60 controllers (counted from route decorators; one tool can wrap several routes, so this is a rough ratio, not a percentage of features). Every tool is gated by the same permission key as the REST route, writes are audited, and checkout needs an explicit confirmation.

| Area | REST routes (approx.) | MCP today | Missing |
|---|---:|---|---|
| Orders, kitchen tickets | 30 + 12 | **Good**: create, add/update/remove items, preview bill, checkout, cancel, refund, split, merge, transfer, accept/reject, kitchen ticket status | receipts and printing, bill share links, order discounts preview, dues |
| Menu | 25 | Categories and items: create, update, delete, recipe item | modifier groups, stations, courses, bulk price change, sales pause, images, combos |
| Tables, floors | 24 + waitlist 4 | Floors, tables, bulk create, status | layouts, QR tokens, table requests and payment requests, waitlist |
| Customers | 12 | list, find by phone, create | update, dues, loyalty, tags |
| Reservations | 8 | list, create, set status | public booking settings |
| Delivery and riders | 10 + 5 | list, assign driver, status, zones list | zone create/edit, rider tools |
| People (HR, attendance) | 21 + 6 | shifts list, leave list/decide, clock in/out, attendance list, staff performance, create staff | create shift, create leave, payroll, documents, roles, users |
| **Inventory and procurement** | **about 117** | **read only: stock items, low stock, suppliers** (new); recipe item creation; storage areas | purchases, receiving, counts, wastage, production, stock journal, transfers, batches. This is the largest gap |
| Accounting | 28 + petty cash 4 | P&L, GST/tax report, expenses list | create expense, ledger, bank, budgets, closing |
| Reports | 5 + schedules 5 | run report | schedules |
| Marketing | 14 | list coupons, list promotions | create coupon/promotion/campaign |
| Operations | 13 | list equipment | everything else |
| Admin and the rest (settings, roles, keys, webhooks, gateways, backups, system, VERI*FACTU, KDS config, NFC, POS devices, gift cards, allergens, imports, notifications, audit log, sign-in, public pages, sync) | roughly the remaining 200 | none | all of it. Much of this should stay out of an AI's reach on purpose (keys, backups, gateways, roles) |

**Reading:** an assistant can run the front of house end to end (take and settle orders, manage the menu and floor, reservations, delivery, shifts, headline reports). It cannot yet do anything meaningful in stock, purchasing, money-in/out or marketing, which is where an owner would most want to ask questions in plain language.

### Proposed order of work
1. **Read-only everywhere first** (cheap and safe): stock movements and batches, purchase history, ledger and bank lines, customer dues, campaign results. Read tools cannot damage data and make "ask about my business" work at once.
2. **Inventory writes** behind the same confirm-before-act rule as checkout: receive a purchase, record wastage, stock count, production.
3. **Remaining menu and customer writes** (modifiers, bulk price, customer update).
4. **Money writes** (expenses, petty cash) with confirmation and the audit trail.
5. **Never exposed:** API keys, roles and permissions, backups and restore, payment gateway credentials, system update.
Each step ships with the permission-gating and audit tests the existing tools have (`mcp-order-tools.spec.ts` is the template).

## 2. Bring-your-own-token "Ask AI" (cloud edition)
Build only after step 1 and most of 2 above, so it launches with parity.
- **Where the key lives:** per restaurant, encrypted at rest with the existing secret box (`integration-hub/secret-box.ts`), never returned to the browser after saving, shown only as its last four characters.
- **Calls go server-side:** the browser talks to OrderRestro, OrderRestro calls the chosen provider with the owner's key. The model sees only what the signed-in staff member's permissions allow (the MCP already enforces this).
- **Providers:** start with one (for example Anthropic) behind a small provider interface, add others after. Each provider needs its own tool-call format mapping; that mapping is the real work, not the settings screen.
- **Safety:** reads run freely; writes show the user a plain-language confirmation first; every action is audited with `via: ai`; a per-restaurant monthly token cap the owner sets; a clear message when the key is invalid or out of credit.
- **Open questions for the team:** data-processing wording for customer data sent to a third-party model, and whether staff without `settings.manage` may use Ask AI at all.

## 3. Edition tiers (Trial, Starter, Growth, Freedom)
Structure first, numbers later. The limits below are **placeholders to be decided by the team, not recommendations**.
- **One table of limits per edition** read from a single place, with "unlimited" as a value, so changing a tier is a data change, not a code change.
- **Candidate dimensions** (pick the few that match cost and value): branches, staff accounts, menu items, orders per month, kiosk/KDS devices, integration API keys and webhooks, Ask AI tokens, report history, backups kept.
- **Enforcement points:** the API (the source of truth, with a clear error naming the limit), plus a friendly warning in the UI before the limit is hit. Never delete or lock existing data when a limit is exceeded; block only new creation.
- **Trial:** all features on, time-boxed, with a visible countdown. **Freedom:** effectively no limits.
- **Self-hosted stays unlimited.** Tiers apply to the cloud edition; the free self-hosted app should not gain limits.
- **Before building:** decide whether limits are checked locally or by a licence service for the cloud edition, and what happens on downgrade.
