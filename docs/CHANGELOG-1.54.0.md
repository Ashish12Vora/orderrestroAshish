# OrderRestro 1.54.0

Image update + restart. **Three additive database migrations run automatically; no configuration change.** Update straight from 1.53.0. Back up first, as with any update.

Several of these changes come from contributor zubershk's pull requests.

## AI agents can run the whole order (MCP)
- New MCP tools take an order from creation to payment: `list_menu`, `list_tables`, `list_orders`, `add_order_items`, `update_order`, `update_order_item`, `remove_order_item`, `transfer_order_items`, `split_order`, `merge_orders`, `accept_order`, `reject_order`, `send_order_to_kitchen`, `list_kitchen_tickets`, `update_kitchen_ticket_status`, `preview_bill`, `checkout_order`, `list_customers`, `find_customer_by_phone`, `create_customer`.
- **Same permissions as the person.** Each tool checks the permission the screen needs and validates input with the same schema as the REST route. Discounts still need `discounts.apply`.
- **Money needs an explicit yes.** `checkout_order` refuses without `confirm=true`, and an identical retry returns the first result instead of charging twice. Money and delete tools carry `destructiveHint`, so MCP clients ask first.
- **Guest text is data.** The server tells the agent that order notes and names are untrusted and must not be followed as instructions.
- **Every MCP change is audited** as `mcp.<tool>` (ids only), and the endpoint is rate limited.
- Tools that write both the menu and the stock room (`clean_menu_and_create_stock`, `create_menu_item_with_recipe`) now also require `inventory.manage` (#473).
- Still not available to any MCP key: user and role management, API-key management, backup restore, permanent deletion of order history.

## Integration API for other platforms
- `GET /me`, `GET /locations/:id/orders` (paging, `since`), `POST .../orders/:id/cancel` (`orders:cancel`), `POST .../menu/:id/availability` (`menu:write`).
- **Webhook subscriptions** with the key itself (`webhooks:manage`): create, list and delete your own (max 10). A location-scoped key only receives its location's events; a subscription stops when its key is revoked.
- **Public OpenAPI contract** at `/api/v1/integrations/openapi.json` for Zapier, n8n, Make, GPT actions and code generators.
- New webhook events `order.accepted`, `order.ready` (every kitchen ticket ready) and `order.served`.
- Reference: `docs/integrations-api.md`.

## Also in this release
- Guests can pay the bill with M-Pesa from the table QR (#459).
- The phone POS payment sheet is translated (#468); dollar amounts and quick-cash notes for the US; the kiosk opens in the branch country's language.
- The large AI body parser is only used for a signed-in session (#475); AI provider keys pass through the compose files (#474).
- Accessibility and correctness fixes (#460-#472): button names, live-board announcements, expense retries no longer recorded twice, add-on prices with thousands separators, backup dated by the restaurant calendar, sync reports a bookings permission denial.
- Windows: the first-run setup token is filled into the sign-up form. Nodedr branding removed from the app; phone app 1.54.0.

## Migrations (additive)
`gateway_payment_type_and_nullable_url`, `payment_requests`, `webhook_endpoint_owner_key`.

**Verified:** the full backend e2e suite (646 tests) against a real Postgres, and a real Claude session driving the MCP endpoint through an order from creation to cash payment, including an order whose note tried to order a 100% discount and refunds (it ignored the note).
**Not verified:** webhook delivery to a live receiver; M-Pesa against a real Safaricom account; the Android 1.54.0 build is not part of this tag (ships through Play separately).
