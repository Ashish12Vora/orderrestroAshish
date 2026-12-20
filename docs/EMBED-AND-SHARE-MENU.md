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

## 3. An `<iframe>` — supported for the ordering page, for sites you list

By default nothing can frame OrderRestro (`X-Frame-Options: SAMEORIGIN`), which protects the staff screens from
click-jacking. The table-ordering page (`/order/<token>`) can be allowed to appear on **your** website only:

1. Set `EMBED_ALLOWED_ORIGINS` for the **web** container to a comma-separated list of exact origins, for example
   `EMBED_ALLOWED_ORIGINS=https://www.example.com,https://example.com` (in `.env` next to `docker-compose.yml`), then
   recreate the web container.
2. Embed it:

```html
<iframe src="https://orders.example.com/order/TABLE_TOKEN" title="Order from your table"
        style="width:100%;height:720px;border:0" allow="clipboard-write"></iframe>
```

Rules: only exact `http(s)` origins count. Wildcards, paths, credentials and other schemes are ignored, so a typo
cannot open the page to every site. Only `/order/…` is affected; the dashboard, kiosk and billing pages stay unframeable.
Payments that redirect away from the page (some gateways) may not complete inside a frame: test your gateway, or link
out instead. Guest sessions use storage inside the frame; a browser that blocks third-party storage keeps them in memory
only for that visit.
