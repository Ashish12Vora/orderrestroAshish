#!/usr/bin/env node
/**
 * check.mjs - prove the website and the AI agent can really reach OrderRestro. Changes nothing, prints no secrets.
 *
 *   node scripts/check.mjs                      # from the site folder (reads ./.env and ./.orderrestro/credentials.env)
 *   node scripts/check.mjs --site http://localhost:3000    # also test the running website's own routes
 *
 * Exit code 0 = everything passed, 1 = something failed (each failure says what to fix).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
const site = argv.includes("--site") ? argv[argv.indexOf("--site") + 1]?.replace(/\/$/, "") : "";
function readEnv(f) { const o = {}; if (existsSync(f)) for (const l of readFileSync(f, "utf8").split("\n")) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m) o[m[1]] = m[2]; } return o; }
const env = { ...readEnv(join(process.cwd(), ".orderrestro", "credentials.env")), ...readEnv(join(process.cwd(), ".env")), ...process.env };
const base = (env.ORDERRESTRO_URL || "").replace(/\/$/, "");
const key = env.ORDERRESTRO_API_KEY, loc = env.ORDERRESTRO_LOCATION_ID, mcpKey = env.ORDERRESTRO_MCP_KEY;

let failed = 0;
const ok = (m) => console.log(`  ok    ${m}`);
const bad = (m, fix) => { failed++; console.log(`  FAIL  ${m}\n        fix: ${fix}`); };
const warn = (m) => console.log(`  warn  ${m}`);
async function http(url, opt = {}) {
  try { const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(15000) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, json: j, text: t }; }
  catch (e) { return { status: 0, error: e.cause?.code || e.message }; }
}
const auth = (k) => ({ Authorization: `Bearer ${k}`, "Content-Type": "application/json" });

console.log("Configuration");
for (const [k, v] of [["ORDERRESTRO_URL", base], ["ORDERRESTRO_API_KEY", key], ["ORDERRESTRO_LOCATION_ID", loc]]) v ? ok(`${k} is set`) : bad(`${k} is missing`, "run scripts/provision.mjs (it writes .env)");
if (!base || !key || !loc) process.exit(1);
if (!/^https?:\/\//.test(base) || base.includes("/api")) bad("ORDERRESTRO_URL must be the bare address, like https://orders.example.com", "remove any /api path and trailing slash");
if (/^ordr_ext_x+$/.test(key)) bad("ORDERRESTRO_API_KEY is still the placeholder", "run scripts/provision.mjs");

console.log("OrderRestro server");
const h = await http(`${base}/api/health`);
if (h.status === 200) ok(`${base} is up`);
else bad(`cannot reach ${base} (${h.status || h.error})`, h.error === "ECONNREFUSED" || h.error === "ECONNRESET" ? "OrderRestro is not running there: `systemctl status nodedr-orderrestro`, and check the port (1995 on a deb install)" : h.error ? "check the URL, DNS and the firewall. If the website runs in Docker, `localhost` is the container itself: use the server's public https address, or http://host.docker.internal:1995" : "that address is not OrderRestro (wrong port or proxy rule)");

console.log("Website key (what the website uses)");
const locs = await http(`${base}/api/v1/integrations/locations`, { headers: auth(key) });
if (locs.status === 200 && Array.isArray(locs.json)) {
  ok(`key accepted, ${locs.json.length} location(s)`);
  locs.json.some((l) => l.id === loc) ? ok("ORDERRESTRO_LOCATION_ID matches a location this key can use") : bad("ORDERRESTRO_LOCATION_ID is not one of this key's locations", `use one of: ${locs.json.map((l) => `${l.name} (${l.id})`).join(", ") || "none"}`);
} else if (locs.status === 401 || locs.status === 403) bad(`key rejected (${locs.status})`, "the key is wrong, revoked or expired, or lacks locations:read: create a new one with scripts/provision.mjs");
else if (locs.status) bad(`unexpected answer ${locs.status}`, locs.text.slice(0, 120));
const menu = await http(`${base}/api/v1/integrations/locations/${loc}/menu`, { headers: auth(key) });
if (menu.status === 200) {
  const n = (menu.json?.categories ?? []).reduce((a, c) => a + (c.items?.length ?? 0), 0);
  n > 0 ? ok(`menu readable: ${n} item(s) in ${menu.json.categories.length} categories`) : warn("menu is empty: load it with scripts/seed-menu.mjs (items need 'Show on website' on)");
} else if (menu.status) bad(`menu read failed (${menu.status})`, "the key needs the menu:read scope");
// Scope probes: an empty body is rejected with 400 when the scope is allowed, and 403 when it is not. Nothing is created.
for (const [path, scope] of [["orders", "orders:write"], ["reservations", "reservations:write"]]) {
  const r = await http(`${base}/api/v1/integrations/locations/${loc}/${path}`, { method: "POST", headers: { ...auth(key), "Idempotency-Key": "check-probe" }, body: "{}" });
  r.status === 400 || r.status === 422 ? ok(`${scope} scope present`) : r.status === 403 ? bad(`${scope} scope missing`, "create a new key with scripts/provision.mjs") : r.status === 404 ? warn(`${path} endpoint not found on this OrderRestro version`) : warn(`${path} probe answered ${r.status}`);
}

console.log("AI agent key (MCP)");
if (!mcpKey) warn("ORDERRESTRO_MCP_KEY not set here (fine if the agent runs elsewhere)");
else {
  const r = await http(`${base}/api/v1/mcp`, { method: "POST", headers: { ...auth(mcpKey), Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
  const text = r.text ?? "";
  const tools = (text.match(/"name":"[a-z_]+"/g) || []).length;
  r.status === 200 && tools > 0 ? ok(`MCP reachable, ${tools} tools`) : r.status === 401 || r.status === 403 ? bad(`MCP key rejected (${r.status})`, "re-run scripts/provision.mjs for a new personal key") : bad(`MCP not usable (${r.status || r.error})`, "the MCP URL is <ORDERRESTRO_URL>/api/v1/mcp; a reverse proxy must pass POST and the Authorization header");
}

if (site) {
  console.log(`Website (${site})`);
  const home = await http(site);
  home.status === 200 ? ok("home page loads") : bad(`home page ${home.status || home.error}`, "start the site (npm start) and check its port");
  const m = await http(`${site}/api/menu`);
  if (m.status === 200 && m.json?.categories) ok(`site -> OrderRestro menu works (${m.json.categories.length} categories)`);
  else if (m.status === 404) warn("this template has no /api/menu (cafe template): that is normal");
  else bad(`site /api/menu answered ${m.status || m.error}`, "the site cannot reach OrderRestro: check .env on the SITE, then restart it (Next.js reads .env at start). In Docker use a URL the container can reach");
  const o = await http(`${site}/api/order`, { method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(site).origin }, body: "{}" });
  o.status === 400 || o.status === 422 ? ok("site /api/order is wired (rejects an empty order)") : o.status === 503 ? bad("site says ordering is not configured", "set ORDERRESTRO_URL, ORDERRESTRO_API_KEY and ORDERRESTRO_LOCATION_ID in the site's environment and restart") : bad(`site /api/order answered ${o.status || o.error}`, "check the site log");
}

console.log(failed ? `\n${failed} problem(s). Fix them and run this again.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
