# Showing your menu and ordering on an existing website

There are three supported ways. Pick by how much control you need.

## 1. Share a link (or QR) to the ordering page — works today, no setup

Every table has a public menu-and-ordering page at

```
https://<your-orderrestro-host>/order/<table-qr-token>
```

The token is the one printed in the table's QR code (Tables → the table → QR). Guests see the live menu,
add items and send the order to the kitchen. Link to it from any site with a normal button:

```html
<a href="https://orders.example.com/order/TABLE_TOKEN" target="_blank" rel="noopener">Order from your table</a>
```

## 2. Build the ordering page into your own site (recommended for a branded website)

Use the Integration API: your site's *server* reads the menu and places orders, and your own pages show
them. Nothing in the browser holds a secret. Full walkthrough, scopes and a working Next.js example:
[`website-integration.md`](website-integration.md) (API reference: [`integrations-api.md`](integrations-api.md)).

## 3. An `<iframe>` — not supported yet

OrderRestro currently tells browsers **not** to let other sites frame its pages
(`X-Frame-Options: SAMEORIGIN` and CSP `frame-ancestors 'self'`). This protects the staff screens from
click-jacking, so an `<iframe src="https://…/order/…">` on another domain will show an empty box. Do not
work around it by loosening the header for the whole app. Supporting an iframe safely needs an allow-list of
the origins that may frame **only** the public ordering pages; that is planned, not shipped.
Until then use option 1 or 2.
