# OrderRestro integrations: MCP server and public API

OrderRestro exposes two separate ways to integrate with it programmatically,
each with its own credential type. Both are managed from **Settings > API
Keys** in the app.

| | **Personal API keys (MCP)** | **Integration API keys** |
|---|---|---|
| Who it's for | You (a staff member), connecting an AI client or script | An external website/system using OrderRestro as a backend |
| Identity | Acts as you, with your exact role permissions | No staff identity — carries its own explicit permission list |
| Created by | Any logged-in staff member, for themselves | Anyone with the `settings.manage` permission (owners/admins) |
| Scope | Everything you can already do in the app | Only what you tick when creating the key, optionally locked to one location |
| Used via | The MCP server (`/api/v1/mcp`) | The REST API (`/api/v1/integrations/*`) |

Both are Bearer tokens: `Authorization: Bearer <key>`. Neither uses cookies,
so both work from outside a browser.

---

## 1. MCP server (for AI clients)

Point an MCP client (Claude Desktop, or any [Model Context
Protocol](https://modelcontextprotocol.io) client) at:

```
https://<your-orderrestro-domain>/api/v1/mcp
```

with header `Authorization: Bearer <personal api key>`. Create a key from
**Settings > API Keys > Personal API keys & MCP > New key**.

The server is stateless HTTP (Streamable HTTP transport, no server-held
session) — every request is authenticated independently by the key.

### Compact endpoint (fewer tokens)

```
https://<your-orderrestro-domain>/api/v1/mcp/compact
```

Same key, same permissions, same audit trail. Instead of the whole catalog it
lists three tools:

| Tool | What it does |
|---|---|
| `find_tools` | Argument schema of tools, by name or search words |
| `read` | Up to 5 read-only tools in one call, with `fields` (keys kept per row) and `limit` |
| `write` | One tool that changes data (marked destructive, so clients ask first) |

**When to use it.** Use it with clients that send every tool definition to the
model. Clients with their own tool search (Claude Code, by default) already
avoid most of that cost and gain little.

**Trade-offs.** The client can no longer approve or block tools one by one:
all changes arrive as `write`, so always-allowing `write` allows every change
your role can make. Keep it on "ask", or use a key with a read-only role.
Server-side permissions and `checkout_order`'s `confirm=true` still apply.
Replies over 60,000 characters are cut off with a notice. A batch counts as
one request against the rate limit.

**Turning it off.** Point the client back at `/api/v1/mcp`, or revoke the key.

**Offline and LAN.** Both endpoints are served by your own backend. No
Cloudflare account or internet connection is needed by the server (your AI
client's model may still need one).

#### Measured token use

Test data: the demo seed (2 orders, no stock items), owner key, 67 tools.
Model: Claude Sonnet 5.6 through `claude -p`, **one run per task**, so treat
the numbers as indicative. Input includes cached tokens, which are billed at a
lower rate, so the money saved is smaller than the token figures.

Client loads all tools (`ENABLE_TOOL_SEARCH=false`):

| Task | Input: standard | Input: compact | Output: standard / compact |
|---|---|---|---|
| Today's summary | 39,311 | 9,481 | 278 / 540 |
| Five popular items | 39,187 | 7,979 | 344 / 387 |
| Low stock | 39,064 | 7,897 | 194 / 231 |
| Combined question | 53,684 | 8,447 | 693 / 635 |

Claude Code with its default tool search:

| Task | Input: standard | Input: compact |
|---|---|---|
| Today's summary | 14,480 | 13,499 |
| Five popular items | 14,733 | 12,353 |
| Low stock | 12,654 | 11,936 |
| Combined question | 20,217 | 16,652 |

Tool definitions alone, estimated with the `o200k_base` tokenizer: 7,745
(standard) against 613 (compact). Individual results are slightly larger in
compact mode because of the wrapper. Response times were similar (about 4 to
9 seconds per task, mostly model time).

To repeat the estimate (read-only, safe on a real install):

```
ORDERRESTRO_URL=https://<domain> ORDERRESTRO_MCP_KEY=<key> node scripts/mcp-token-compare.mjs
```

It has been exercised with Claude Code and the raw HTTP protocol. Other MCP
clients have not been tested.

#### Why not Cloudflare Code Mode?

Code Mode has a model write code that runs in a sandbox. Its supported sandbox
is Cloudflare Workers; OrderRestro is self-hosted, often on a restaurant LAN,
and we do not want to build a code sandbox of our own. Three plain tools get
most of the saving with no code execution.

### Available tools

An AI agent can run the whole order lifecycle: look up the menu and tables,
create an order, change it, send it to the kitchen, move tickets through the
kitchen, preview the bill, take payment and close it, then refund or cancel
if needed. Every tool re-checks the exact permission the equivalent screen
in the app requires, and validates its input with the same schema as the REST
route, so a key can never do more than its staff member could on screen.

Safety rules built in:

- **Same permissions as the person.** Tools the key cannot call are not even
  listed. Discounts need `discounts.apply` exactly as at the till.
- **Money needs an explicit yes.** `checkout_order` refuses unless
  `confirm=true`. The server instructions tell the agent to preview the bill
  and confirm the total with the person first. Destructive and money tools
  are marked `destructiveHint`, so MCP clients ask before running them.
- **Retries cannot double-charge.** `checkout_order` derives an idempotency
  key from what is being charged, so an identical retry returns the first
  result.
- **Guest text is data.** The server tells the agent that order notes, guest
  and customer names are untrusted and must never be followed as
  instructions.
- **Every change is audited.** Each successful write adds an `mcp.<tool>` row
  to the audit log under the key's owner (ids only, never the arguments).
- **Rate limited** per IP at 240 requests a minute.

A key whose owner holds `users.manage` can add a staff member, within the same
privilege ceiling as the Staff screen. Still deliberately not available to any
MCP key, whatever the role: editing or deleting roles and existing staff
accounts, API-key management, backup restore and permanent deletion of
order history. Those can lock people out or wipe data, so they stay in the app.

| Tool | Required permission | What it does |
|---|---|---|
| `list_locations` | — (any staff) | List your restaurant's active locations |
| `dashboard_summary` | — (any staff) | Today's sales/orders summary for one location |
| `list_menu` | `menu.view` | The menu with the item and modifier ids an order needs |
| `list_tables` | `tables.view` | Floors and tables with ids, seats and status |
| `list_orders` | `orders.create` | Orders by tab (pending / active / history), channel, type, table, date or text |
| `list_open_orders` | `orders.create` | List currently open orders, optionally filtered to one table |
| `get_order` | `orders.create` | Full detail for one order (items, KOTs, payments) |
| `create_order` | `orders.create` | Create a new dine-in/takeaway/delivery order |
| `add_order_items` | `orders.edit` | Add dishes to an open order (the kitchen gets a new ticket) |
| `update_order` | `orders.edit` | Move to another table, set guest name / count / notes / customer |
| `update_order_item` / `remove_order_item` | `orders.edit` | Change a line's quantity, or remove it with a reason |
| `transfer_order_items` / `split_order` / `merge_orders` | `orders.edit` | Move lines to another bill, split a bill, merge two bills |
| `accept_order` / `reject_order` | `orders.accept` | Accept or decline an online order waiting for acceptance |
| `send_order_to_kitchen` | `orders.edit` | Release a table order held for online payment |
| `list_kitchen_tickets` / `update_kitchen_ticket_status` | `kds.manage` | The live kitchen board; move a ticket NEW → ACCEPTED → PREPARING → READY → SERVED |
| `preview_bill` | `bills.print` | The server-priced bill (read-only, never charges) |
| `checkout_order` | `bills.print` | Record payment and close the bill. Needs `confirm=true`; discounts need `discounts.apply` |
| `list_customers` / `find_customer_by_phone` / `create_customer` | `customers.manage` | Look up or add customers |
| `cancel_order` | `orders.cancel` | Cancel an OPEN order the kitchen hasn't started |
| `refund_order` | `refunds.process` | Refund some or all of a PAID order |
| `list_reservations` | `reservations.manage` | List reservations, optionally on one date |
| `create_reservation` | `reservations.manage` | Book a table |
| `update_reservation_status` | `reservations.manage` | Transition a reservation's status |
| `list_deliveries` / `list_delivery_zones` | `delivery.manage` | Active or finished deliveries; the location's delivery zones |
| `assign_driver` / `update_delivery_status` | `delivery.manage` | Assign a driver; move a delivery along (picked up, delivered, failed) |
| `list_shifts` / `list_leave_requests` / `decide_leave_request` / `staff_performance` | `staff.manage` | Schedules, leave (approve/reject), per-staff sales and hours |
| `profit_and_loss` / `gst_report` / `list_expenses` | `accounting.manage` | Net sales, expenses and payroll cost; tax by rate; recorded expenses |
| `run_report` | `reports.access` | Any catalog report (sales-daily, popular-items, food-cost, peak-hours, retention, …) as columns + rows |
| `list_coupons` / `list_promotions` | `marketing.manage` | Coupon codes with usage; happy-hour discounts |
| `list_equipment` | `operations.manage` | Equipment with next service date and overdue flags |
| `list_stock_items` / `list_low_stock` / `list_suppliers` | `inventory.manage` | Read-only stock: items with on-hand and reorder level (max 200 rows, flagged if truncated), items at or below reorder level, suppliers |
| `list_attendance` | `attendance.manage` | List staff clock-in/out records for a location, optionally one date or one staff member |
| `clock_in` / `clock_out` | — (any staff) | Clock the calling staff member in at a location / out of their open shift |
| `create_menu_category` / `update_menu_category` / `delete_menu_category` | `menu.manage` | Manage menu categories |
| `create_menu_item` / `update_menu_item` / `delete_menu_item` | `menu.manage` | Manage menu items (price, image, availability, etc.) |
| `create_staff_member` | `users.manage` | Add a staff member (name, email, role, PIN). Never above the caller's own access, never an owner |
| `create_menu_item_with_recipe` | `menu.manage` + `inventory.manage` | Create or update a dish and link its recipe ingredients, with automatic stock deduction |
| `clean_menu_and_create_stock` | `menu.manage` + `inventory.manage` | Move accidental raw-ingredient items off the sales menu into the stockroom |
| `assign_storage_areas` | `inventory.manage` | Allocate unassigned ingredients to Dry Store, Walk-in Fridge or Freezer by food-safety rules |
| `create_floor` / `update_floor` | `tables.manage` | Manage floors/sections |
| `create_tables_bulk` / `update_table` / `update_table_status` / `delete_table` | `tables.manage` | Manage individual tables |

### Example: one order, start to finish

1. `list_locations`, then `list_menu` and `list_tables` for the ids.
2. `create_order` with `items`, then `add_order_items` if the guest adds more.
3. Online order? `list_orders` with `tab=pending`, then `accept_order`.
4. `update_kitchen_ticket_status` as the kitchen works the ticket.
5. `preview_bill`, confirm the total with the person, then `checkout_order`
   with `confirm=true` and `payments`.

### Example: list tools

```bash
curl -X POST https://your-domain/api/v1/mcp \
  -H "Authorization: Bearer ordr_staff_..." \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### Example: create a reservation

```bash
curl -X POST https://your-domain/api/v1/mcp \
  -H "Authorization: Bearer ordr_staff_..." \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc": "2.0", "id": 2, "method": "tools/call",
    "params": {
      "name": "create_reservation",
      "arguments": {
        "branchId": "...",
        "customerName": "Jane Doe",
        "guestCount": 4,
        "reservedAt": "2026-08-25T19:00:00Z"
      }
    }
  }'
```

---

## 2. Integration API (for an external website's backend)

A REST API an external system calls as OrderRestro's backend — browse a
location's menu, place an order, book a table, check status. Create a key
from **Settings > API Keys > Integration API keys > New key**: pick a name,
optionally scope it to one location ("selected location"), and tick the
exact permissions ("scopes") it needs.

**This is meant for server-to-server calls** — your website's own backend
calling OrderRestro. Keep the key in the backend's environment (for Next.js:
a server-only variable *without* the `NEXT_PUBLIC_` prefix, used only in Route
Handlers / Server Actions). Never put it in browser JavaScript, a static
bundle or source control. The key is a reusable credential, not a per-resource
token, so treat it like any other API secret. Give it only the scopes it
needs: for a typical website `locations:read`, `menu:read`, `orders:write`,
`orders:read` and, only if the site must show or forward the customer's mobile
and address, `orders:read_customer`.

To expose the API on the internet, and a complete Next.js example, see
[website-integration.md](website-integration.md).

Base URL: `https://<your-orderrestro-domain>/api/v1/integrations`

Every request needs `Authorization: Bearer <integration api key>`. A
request to a scope the key wasn't granted returns `403`; a request for a
`branchId` outside the key's own location scope (or a different
restaurant entirely) returns `403`/`404`.

### Importing the contract

The machine-readable OpenAPI 3 description of this API is served without
authentication at `GET /api/v1/integrations/openapi.json`. Import it into
Zapier, Make, n8n, a custom GPT action or any code generator. It contains
only the routes in this section.

### `GET /me`

No scope needed. Returns the key's name, scopes, expiry and the locations it
can use, so a connector can verify its credentials before doing anything else.

### Webhook subscriptions: `/webhooks`

Scope: `webhooks:manage`. A platform can subscribe itself instead of asking an
admin to click through Settings. `POST /webhooks` with `{ "url", "events",
"description"? }` (https only; `GET /webhooks/events` lists the names) returns the
signing secret **once**. `GET /webhooks` lists, `DELETE /webhooks/:id` removes.
A key sees and removes only the webhooks it created (at most 10), a
location-scoped key only receives its own location's events, and the
subscription stops the moment the key is revoked. Deliveries are signed as
described under Webhooks below.

### `GET /locations`

Scope: `locations:read`. Lists active locations. If the key is scoped to
one location, only that location is returned.

```bash
curl -H "Authorization: Bearer ordr_ext_..." \
  https://your-domain/api/v1/integrations/locations
```

```json
[{ "id": "...", "name": "Main Branch", "address": "...", "phone": "..." }]
```

### `GET /locations/:branchId/menu`

Scope: `menu:read`. Categories and active items that the owner has switched
on under "Show on website", with each item's modifier groups (the
`modifierIds` you may send when ordering) and its optional ordering window
(`availableFrom` / `availableTo`, `"HH:mm"`). Contains no customer data.

Items can also have a temporary sales pause. If `pausedUntil` is in the future,
disable ordering for that item and display the return time using the response's
`timezone`. A null or elapsed deadline means the temporary pause is over.
If a pause starts after the menu loads, submitting the item returns HTTP 409
with code `ITEM_UNAVAILABLE`. Refresh the menu before retrying.

```json
{
  "locationId": "...",
  "locationName": "Main Branch",
  "timezone": "Asia/Kolkata",
  "categories": [
    {
      "id": "...", "name": "Starters",
      "items": [
        {
          "id": "...", "name": "Spring Rolls", "price": "199", "taxRatePercent": "5",
          "isVeg": true, "spiceLevel": "NONE", "allergens": [],
          "availableFrom": null, "availableTo": null, "pausedUntil": null,
          "modifierGroups": [
            { "id": "...", "name": "Dip", "minSelect": 0, "maxSelect": 1, "isRequired": false,
              "modifiers": [{ "id": "...", "name": "Sweet chilli", "priceAdjustment": "20", "isDefault": false }] }
          ]
        }
      ]
    }
  ]
}
```

#### Optional allergen information

When a branch enables allergen declarations, menu items and modifiers also contain `allergenInformation`:

```json
{
  "enabled": true,
  "complete": false,
  "results": [
    { "code": "milk", "name": "Milk", "state": "PRESENT" },
    { "code": "peanuts", "name": "Peanuts", "state": "UNKNOWN" }
  ],
  "legacyWarnings": [],
  "capturedAt": "2026-12-01T12:00:00.000Z",
  "validUntil": "2026-12-08T12:00:00.000Z",
  "includesAlternatives": false
}
```

States are `PRESENT`, `MAY_CONTAIN`, `DECLARED_ABSENT` and `UNKNOWN`. Preserve positive warnings even when
`complete` is false. Combine selected modifiers with the base item; never subtract warnings for removal options.
An empty legacy `allergens` array, missing structured field or incomplete summary is not evidence of absence.
This field is omitted when the feature is disabled. Existing `allergens` remains compatible.

The response contains no supplier documents, source references, reviewer identities or staff evidence history.
Treat `capturedAt` as a snapshot time, refresh the menu and tell guests to verify their requirements with staff.
Never label a dish safe or allergen-free based on this field. Professional/local workflow validation remains pending;
see [limitations and operator responsibilities](ALLERGENS.md).

### `POST /locations/:branchId/orders`

Scope: `orders:write`. Creates a takeaway or delivery order.

```bash
curl -X POST https://api.example.com/api/v1/integrations/locations/<branchId>/orders \
  -H "Authorization: Bearer $ORDERRESTRO_API_KEY" \
  -H "Idempotency-Key: 2f1a9a52-6c1c-4a39-9b0e-3f9e0f4c6d11" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "DELIVERY",
    "customerName": "Jane Doe",
    "customerPhone": "+91 98765 43210",
    "customerEmail": "jane@example.com",
    "delivery": { "address": "12 MG Road, Flat 4B", "pincode": "700001" },
    "scheduledFor": "2026-11-01T13:30:00Z",
    "notes": "Ring the bell twice",
    "items": [{ "menuItemId": "...", "quantity": 2, "modifierIds": [], "kitchenNote": "no onion" }]
  }'
```

| Field | Rules |
|---|---|
| `type` | `TAKEAWAY` (default) or `DELIVERY` |
| `customerName` | required, 1-80 chars |
| `customerPhone` | required, digits with optional `+`, spaces, `()`, `-` (6-20 chars) |
| `customerEmail` | optional, valid email |
| `delivery` | **required for `DELIVERY`**: `address` (5-300), `pincode` (3-12), optional `phone` (defaults to `customerPhone`) |
| `scheduledFor` | optional requested time, ISO 8601, at least 10 minutes ahead |
| `notes` | optional, up to 500 chars |
| `items` | 1-50 lines; `quantity` 1-99; up to 20 `modifierIds`; `kitchenNote` up to 200 |
| `items[].comboSelections` | optional; on a customer-choice combo, the picks as `[{ "componentItemId": "...", "quantity": 2 }]` — the same component may repeat, and the quantities must sum between the combo's minimum and maximum (the server validates and refuses otherwise) |

**Totals are always computed by the server** from the current menu, modifier
prices, tax settings and the location's delivery zone. Any price, total, fee
or discount field in the request is ignored. If the location has delivery
zones, the pincode must fall inside one and the order must reach its minimum.
Orders arrive as "pending acceptance" unless the location auto-confirms.

**Idempotency.** Send an `Idempotency-Key` (8-64 characters of
`A-Z a-z 0-9 _ -`, a UUID is ideal) generated once per checkout attempt. A
retry with the same key, from the same API key, returns the original order
and creates nothing, including when two retries arrive at the same time. The
same key with a *different* body is refused with `422`, so generate a fresh
key per order. Without the header,
retries create duplicates.

The response is the order in the shape below (without customer details):

```json
{
  "id": "...", "orderNumber": "20261030-0007", "type": "DELIVERY",
  "status": "OPEN", "acceptance": "PENDING", "kitchenStatus": [],
  "createdAt": "...", "scheduledFor": null, "notes": null,
  "items": [{ "name": "Margherita", "quantity": 2, "unitPrice": 200, "lineTotal": 400,
              "kitchenNote": null, "modifiers": [], "comboComponents": [] }],
  "totals": { "subtotal": 400, "tax": 19.05, "discount": 0, "deliveryFee": 40, "total": 440, "paid": 0 },
  "fulfillment": { "deliveryStatus": "UNASSIGNED", "etaAt": "...", "deliveredAt": null }
}
```

`fulfillment` is `null` for takeaway. `acceptance` is `PENDING`, `ACCEPTED` or
`REJECTED`; `status` is `OPEN`, `BILLED`, `PAID` or `CANCELLED`;
`deliveryStatus` is `UNASSIGNED`, `ASSIGNED`, `PICKED_UP`, `DELIVERED` or
`FAILED`. Prices are tax-inclusive (see ARCHITECTURE.md). On a customer-choice
combo line, `comboComponents` lists the picks frozen at sale time
(`[{ "name": "...", "quantity": 2 }]` per combo unit); it is empty on other lines.

### `POST /locations/:branchId/rewards`

Points, rewards and the referral link for a signed-in website customer.

```json
{ "customerPhone": "+91 98765 43210", "customerName": "Asha" }
```

Returns `points`, `pointValue`, `balanceValue`, `rewards[]` (what the balance
buys), `code` (the customer's personal referral code, or `null` when referral
rewards are off), `sharerPoints`, `referredPoints`, `invited`, `rewarded` and
recent `history`. Needs the `orders:write` scope. Only call it for a customer
your own site has authenticated. See [REFERRALS.md](./REFERRALS.md).

Orders accept three more optional fields: `referralCode`, `sharedItemId` and
`redeemPoints`; the order response then includes `rewards.referral` and
`rewards.redeem`. Points are only redeemed up to the balance and the bill's value.

### `GET /locations/:branchId/orders`

Scope: `orders:read`. The orders this key placed, newest first. Query:
`status` (`OPEN`, `BILLED`, `PAID`, `CANCELLED`), `since` (ISO time, to sync
only what is new), `limit` (1-100, default 25), `cursor`, and `include=customer`
(needs `orders:read_customer`). The response is `{ "data": [...], "nextCursor" }`;
pass `nextCursor` back as `cursor` for the next page, `null` means the end.

### `POST /locations/:branchId/orders/:orderId/cancel`

Scope: `orders:cancel`. Body `{ "reason": "..." }`. Cancels an order this key
placed, the way a customer changing their mind would: refused once the kitchen
has started cooking, and a paid order is never touched (that is a refund, done
by staff).

### `POST /locations/:branchId/menu/:itemId/availability`

Scope: `menu:write`. `{ "available": false, "minutes": 60 }` marks a dish sold
out for a while; `{ "available": true }` puts it back. For inventory and
aggregator systems.

### `GET /locations/:branchId/orders/:orderId`

Scope: `orders:read`. Same shape as above, for polling an order's progress.
**An integration key can only read orders that key itself placed**; any other
order (staff, QR, kiosk, another key, another location) is a `404`.

Add **`?include=customer`** to also receive the details needed to fulfil it.
This needs the separate **`orders:read_customer`** scope; asking without it is
`403`. Without `include`, no personal data is ever returned.

```json
{
  "...": "everything above, plus:",
  "customer": { "name": "Jane Doe", "phone": "+91 98765 43210", "email": "jane@example.com" },
  "delivery": { "address": "12 MG Road, Flat 4B", "pincode": "700001", "phone": "+91 98765 43210" }
}
```

`delivery` is `null` for takeaway. Loyalty balances, wallet, allergy notes,
staff ids, tables and driver details are never part of an integration
response.

### `POST /locations/:branchId/reservations`

Scope: `reservations:write`. Books a table.

```bash
curl -X POST https://your-domain/api/v1/integrations/locations/<branchId>/reservations \
  -H "Authorization: Bearer ordr_ext_..." \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Jane Doe",
    "phone": "+15550100",
    "guestCount": 4,
    "reservedAt": "2026-08-25T19:00:00Z",
    "durationMinutes": 90
  }'
```

Online bookings through this endpoint are capped at what the location's two
largest tables can seat (e.g. a location with 4- and 6-seat tables caps
online bookings at 10 guests). A `guestCount` above that cap is rejected
with `400` and a message asking the guest to call the restaurant directly —
staff can still book any party size from the dashboard, where a host can
merge tables or make a judgment call the API can't. A location with no
tables configured yet has no cap applied.

### `GET /locations/:branchId/reservations/:reservationId`

Scope: `reservations:read`. Returns the reservation's current status
(`RESERVED`, `CONFIRMED`, `ARRIVED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`).

### Errors

Standard HTTP status codes: `401` missing/invalid/revoked key, `403`
missing scope or wrong location, `404` location/order/reservation not
found (also: an order this key did not place), `400` invalid request body
(`message: "Validation failed"` with an `issues` array), `409` conflict,
`413` body over 100 KB, `422` idempotency key reused with a different request, `429` rate limited (see `Retry-After`). Error bodies are
`{ "message": "...", "error": "...", "statusCode": ... }`.

For an oversized JSON request, the response contains `statusCode: 413`,
`error: "Payload Too Large"` and `message: "request entity too large"`.
Reduce the payload before retrying. The configured `BODY_LIMIT` applies here.

### Rate limits

Each integration key is limited to **30 write requests/minute** (placing
orders and bookings) and **300 read requests/minute**, counted per key, so
they do not depend on client IPs behind a proxy or tunnel. Tune with
`INTEGRATION_WRITE_LIMIT_PER_MIN` / `INTEGRATION_READ_LIMIT_PER_MIN` on the
backend. The app-wide 300 requests/minute per-IP limit still applies on top.
JSON bodies are capped at 100 KB (`BODY_LIMIT`). A `429` carries `Retry-After`.

---

### `GET /locations/:branchId/delivery-quote?pincode=700001`

Scope: `menu:read`. Fee, minimum order and ETA for a delivery pincode, so a
website can show the price before the guest orders:

```json
{ "deliverable": true, "zoneName": "Central", "fee": 40, "minOrderAmount": 150, "etaMinutes": 30 }
```

`{ "deliverable": false }` when the pincode is outside every zone.

### Delivery and scheduled orders

`POST /locations/:branchId/orders` also accepts:

- `delivery` — `{ "address": "...", "pincode": "...", "phone": "..." }`.
  Always required for `type: "DELIVERY"`, and always stored on the order. If
  the location has delivery zones, the pincode must be inside one and the
  order must reach its minimum; the zone's fee is added at payment and shown in
  `totals.deliveryFee`. A location with no zones has no fee or zone check.
- `scheduledFor` — ISO time at least 10 minutes ahead. The kitchen ticket is
  released about 25 minutes before it (click & collect / pre-orders).

## 3. Webhooks (events pushed to your system)

Add one under **Settings > Webhooks**. Each request is a `POST` with a JSON
body `{ "event", "createdAt", "data" }` and these headers:

- `X-OrderRestro-Event` — the event name
- `X-OrderRestro-Delivery` — unique delivery id (use it to de-duplicate)
- `X-OrderRestro-Signature` — `t=<unix seconds>,v1=<hex>` where `v1` is the
  HMAC-SHA256 of `"<t>.<raw body>"` using the endpoint's signing secret
  (shown once when you create it). Reject requests older than 5 minutes.

Events: `order.created`, `order.accepted`, `order.ready` (every kitchen ticket
of the order is ready), `order.served`, `order.paid`, `order.cancelled`,
`reservation.created`, `delivery.updated`, `campaign.message`. Together with the
orders list above, a platform can follow an order to the end without polling.

Any 2xx response accepts a delivery. Anything else is retried after 1 min,
5 min, 30 min, 2 h and 12 h, then marked failed (visible in the log).

Webhook URLs must be `https`, and must not point at a private/internal
address. On a self-hosted LAN where the receiver is on the local network,
set `WEBHOOKS_ALLOW_PRIVATE=true` (and `WEBHOOKS_ALLOW_INSECURE=true` for
plain `http`) on the backend.

Verifying in Node:

```js
const crypto = require('crypto');
function verify(secret, rawBody, header) {
  const p = Object.fromEntries(header.split(',').map((x) => x.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(p.t)) > 300) return false;
  const mac = crypto.createHmac('sha256', secret).update(`${p.t}.${rawBody}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(p.v1));
}
```

## Orders from delivery platforms (inbound webhook)

Zomato, Swiggy and aggregators (UrbanPiper, Petpooja, Dotpe) send orders *to*
OrderRestro through a signed endpoint per restaurant and provider,
`POST /api/v1/integration-hub/webhook/<restaurantId>/<provider>`, with
`X-OrderRestro-Timestamp` and `X-OrderRestro-Signature: sha256=<hmac>` headers
(different from the outbound webhook headers above). The URL and secret are in
**Settings > Integrations > Food Delivery Platforms**. Full contract, events and
guarantees: [INTEGRATIONS.md](INTEGRATIONS.md). If you publish it through a
tunnel, expose only that path and return 404 for everything else.

## Email

Campaign email is sent through your own SMTP server. Set on the backend:
`SMTP_URL=smtp://user:pass@host:587` and `SMTP_FROM="My Cafe <hello@mycafe.com>"`.
Without them, email campaigns refuse to send (nothing is queued silently).

For a step-by-step example, see the [SendLayer SMTP setup guide](sendlayer-email.md). SendLayer sponsors OrderRestro and is one optional provider; you may use another SMTP service. SendLayer does not permit bulk promotional campaigns under its acceptable-use policy.

## Two-factor authentication

Each user can turn on authenticator-app 2FA under **Settings > Security**.
`POST /api/v1/auth/login` then also needs `totp` (a 6-digit code or one
recovery code); without it the server answers `401 TWO_FACTOR_REQUIRED`.
PIN quick-login is refused for accounts that use it. An owner can reset a
staff member's 2FA from **Settings > Staff**. Secrets are stored encrypted
with a key derived from `JWT_SECRET` (or `TWO_FACTOR_KEY` if set) — keep that
value stable, or authenticator codes stop working until recovery codes are
used.

## Security model

- Integration keys carry **no staff identity** — a leaked key can only do
  exactly what its scopes and location allow, never anything a staff login
  could do beyond that.
- Personal (MCP) keys **inherit your exact role permissions** — revoke one
  immediately if you suspect it leaked, same as a password.
- Every key is shown in full exactly once, at creation. Only a masked last
  four characters are ever stored or displayed again.
- Keys can carry an optional expiry (`expiresAt`) and can be rotated from
  Settings > API Keys or `POST /api/v1/integration-api-keys/:id/rotate`.
- Revoking a key takes effect immediately — the next request with that key
  gets `401`.
- Customer phone/email/address are readable only with the dedicated
  `orders:read_customer` scope, only on orders the same key placed, and only
  when explicitly requested. Menu, location and public QR/kiosk responses
  never contain customer data.
- Limitations: the key is a bearer secret (anyone holding it has its scopes);
  orders are bound to the key that placed them (rotating a key moves them to
  the new one; creating a separate key does not); rate limiting is in memory and resets on
  restart. The `order.created` webhook payload still includes the delivery
  address and phone, delivered only to endpoints an admin configured and signed.
