import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTicketHtml, escapeHtml, type TicketData } from "./kiosk-ticket.ts";

const base: TicketData = {
  restaurantName: "Bar <Demo> & Co",
  orderNumber: "20261017-0007",
  createdAt: "2026-10-17T10:30:00Z",
  serviceLabel: "Para llevar",
  items: [{ name: 'Café "solo"', quantity: 2, lineTotal: "3.5" }],
  subtotal: "3.5",
  taxAmount: "0.32",
  totalAmount: "3.5",
  taxLabel: "IVA",
  taxMode: "INCLUSIVE",
  locale: "es-ES",
  currency: "EUR",
  labels: {
    order: "Pedido",
    total: "Total",
    taxIncluded: "Incluye",
    notPaid: "NO PAGADO",
    payAtCounter: "Pague en caja",
  },
};

test("escapes HTML in restaurant and item names", () => {
  const html = buildTicketHtml(base);
  assert.ok(html.includes("Bar &lt;Demo&gt; &amp; Co"));
  assert.ok(html.includes("Café &quot;solo&quot;"));
  assert.ok(!html.includes("<Demo>"));
  assert.equal(escapeHtml("<script>"), "&lt;script&gt;");
});

test("is laid out for 80 mm paper and formats money for the locale/currency", () => {
  const html = buildTicketHtml(base);
  assert.ok(html.includes("size: 80mm auto"));
  assert.ok(html.includes("width: 80mm"));
  assert.match(html, /3,50\s€/);
  assert.ok(html.includes("Incluye IVA"));
});

test("follows the branch paper width: 58 mm when set, 80 mm otherwise", () => {
  const narrow = buildTicketHtml({ ...base, paperWidthMm: 58 });
  assert.ok(narrow.includes("size: 58mm auto"));
  assert.ok(narrow.includes("width: 58mm"));
  assert.ok(!narrow.includes("80mm"));
  assert.ok(buildTicketHtml({ ...base, paperWidthMm: 76 }).includes("size: 80mm auto"));
});

test("uses the configured restaurant time zone for the ticket", () => {
  assert.ok(buildTicketHtml({ ...base, timeZone: "Asia/Tokyo" }).includes("19:30"));
  assert.ok(buildTicketHtml({ ...base, timeZone: "America/Sao_Paulo" }).includes("7:30"));
});

test("preserves the recorded amount on tickets in zero-minor-unit currencies", () => {
  const html = buildTicketHtml({ ...base, currency: "JPY", locale: "en", totalAmount: "6.25" });
  assert.ok(html.includes("¥6.25"));
});

test("never claims the order is paid and omits a zero tax row", () => {
  const html = buildTicketHtml({ ...base, taxAmount: "0" });
  assert.ok(html.includes("NO PAGADO"));
  assert.ok(!html.includes("Incluye IVA"));
});
