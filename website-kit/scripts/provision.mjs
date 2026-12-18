#!/usr/bin/env node
/**
 * provision.mjs - connect a new website to a freshly installed OrderRestro.
 *
 * What it does (all through OrderRestro's own API, no database access):
 *   1. First run: creates the restaurant + owner with the one-time setup token.
 *      Already set up: signs in with the owner email + password instead.
 *   2. Creates an Integration API key for the website (menu, orders, reservations) locked to one location.
 *   3. Creates a personal API key for the AI agent's MCP connection.
 *   4. Writes the website's .env, plus .orderrestro/credentials.env for the MCP key (both mode 600, git-ignored).
 *
 * Zero dependencies (Node 20+). Secrets are never printed; the owner password is read from the
 * ORR_OWNER_PASSWORD environment variable, not from the command line.
 *
 *   ORR_OWNER_PASSWORD='...' node provision.mjs \
 *     --url https://orders.example.com --site-url https://www.example.com --site-dir ./my-site \
 *     --setup-token <token> --restaurant "Saffron Table" --owner "Asha Rao" --email owner@example.com
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? "true" : all[i + 1]]] : acc), []),
);
const need = (k) => args[k] || fail(`Missing --${k}`);
function fail(msg) { console.error(`ERROR: ${msg}`); process.exit(1); }

const base = need("url").replace(/\/$/, "");
const email = need("email");
const password = process.env.ORR_OWNER_PASSWORD || fail("Set ORR_OWNER_PASSWORD in the environment (the owner's password, 8+ characters).");
const siteDir = resolve(args["site-dir"] || ".");
const siteUrl = (args["site-url"] || "").replace(/\/$/, "");

let cookie = "";
async function api(path, { method = "GET", body, auth = true } = {}) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(auth && cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const session = setCookie.map((c) => c.split(";")[0]).find((c) => c.startsWith("nodedr_session="));
  if (session) cookie = session;
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) fail(`${method} ${path} -> ${res.status}: ${json?.message ? [].concat(json.message).join("; ") : text.slice(0, 200)}`);
  return json;
}

// 1. owner session
const status = await api("/auth/setup-status", { auth: false });
if (!status.isSetup) {
  const token = args["setup-token"] || fail("This OrderRestro is not set up yet: pass --setup-token (on the server: `sudo docker exec nodedr-orderrestro-backend cat /data/state/setup-token`).");
  await api("/auth/register", { method: "POST", auth: false, body: {
    restaurantName: need("restaurant"), branchName: args.branch || "Main Branch", ownerName: need("owner"), email, password, setupToken: token,
  } });
  console.log("Created the restaurant and owner account.");
} else {
  await api("/auth/login", { method: "POST", auth: false, body: { email, password } });
  console.log("Signed in as the existing owner.");
}

// 2. location
const branches = await api("/branches");
if (!branches.length) fail("No active location found.");
const branch = args.branch ? branches.find((b) => b.name === args.branch) ?? branches[0] : branches[0];

// 3. keys. Re-running creates NEW keys; revoke old ones in Settings > API Keys if you no longer need them.
const stamp = new Date().toISOString().slice(0, 10);
const integ = await api("/integration-api-keys", { method: "POST", body: {
  name: `Website ${stamp}`, branchId: branch.id,
  scopes: ["locations:read", "menu:read", "orders:write", "orders:read", "reservations:write", "reservations:read"],
} });
const mcp = await api("/staff-api-keys", { method: "POST", body: { name: `AI agent ${stamp}` } });

// 4. files
function writeSecret(file, text, append = false) {
  mkdirSync(dirname(file), { recursive: true });
  (append ? appendFileSync : writeFileSync)(file, text, { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* best effort on non-POSIX */ }
}
const envFile = join(siteDir, ".env");
if (existsSync(envFile) && args.force !== "true") fail(`${envFile} already exists. Re-run with --force to overwrite it.`);
writeSecret(envFile, [
  "# Written by provision.mjs. Never commit this file.",
  `SITE_URL=${siteUrl || "https://www.example.com"}`,
  `ORDERRESTRO_URL=${base}`,
  `ORDERRESTRO_API_KEY=${integ.token}`,
  `ORDERRESTRO_LOCATION_ID=${branch.id}`,
  `ORDER_COOKIE_SECRET=${randomBytes(32).toString("hex")}`,
  "",
].join("\n"));
writeSecret(join(siteDir, ".orderrestro", "credentials.env"), [
  "# MCP (AI agent) credentials. Acts with the OWNER's permissions: keep it private, never commit it.",
  `ORDERRESTRO_URL=${base}`,
  `ORDERRESTRO_LOCATION_ID=${branch.id}`,
  `ORDERRESTRO_MCP_KEY=${mcp.token}`,
  "",
].join("\n"));
const gi = join(siteDir, ".gitignore");
const ignore = existsSync(gi) ? readFileSync(gi, "utf8") : "";
for (const line of [".env", ".orderrestro/"]) if (!ignore.split("\n").includes(line)) appendFileSync(gi, (ignore && !ignore.endsWith("\n") ? "\n" : "") + line + "\n");

console.log(JSON.stringify({
  ok: true,
  location: { id: branch.id, name: branch.name },
  websiteKey: `ordr_ext_...${integ.lastFour}`,
  mcpKey: `ordr_staff_...${mcp.lastFour}`,
  wrote: [envFile, join(siteDir, ".orderrestro", "credentials.env")],
  mcpUrl: `${base}/api/v1/mcp`,
}, null, 2));
