#!/usr/bin/env node
/**
 * seed-menu.mjs - load a menu into OrderRestro through the MCP server.
 *
 *   node seed-menu.mjs menu.json [--image-base https://www.example.com]
 *
 * menu.json: { "categories": [ { "name": "Starters", "items": [
 *     { "name": "Veg Momo", "price": 60, "isVeg": true, "description": "...", "image": "/images/menu/momo.webp" } ] } ] }
 * Items appear on the website straight away (categories are created with "Show on website" on).
 * "image" paths are prefixed with --image-base so OrderRestro stores a public HTTPS URL (deploy the website first, or omit images and add them later).
 * Safe to re-run: what already exists on the website (same category and dish name) or was created before (tracked in .orderrestro/seeded-menu.json) is skipped. Run it from the site folder so ./.env is found.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rpc } from "./mcp.mjs";

const [file, ...rest] = process.argv.slice(2);
if (!file) { console.error("Usage: node seed-menu.mjs menu.json [--image-base https://www.example.com]"); process.exit(1); }
const imageBase = rest[rest.indexOf("--image-base") + 1]?.replace(/\/$/, "") ?? "";
const menu = JSON.parse(readFileSync(file, "utf8"));
const call = async (name, args) => {
  const r = await rpc("tools/call", { name, arguments: args });
  const text = r.content?.map((c) => c.text).join("\n") ?? "";
  if (r.isError) throw new Error(`${name}: ${text}`);
  try { return JSON.parse(text); } catch { return text; }
};

const [loc] = await call("list_locations", {});
const branchId = process.env.ORDERRESTRO_LOCATION_ID || loc.id;
// The MCP server has no "list menu" tool, so remember what was created in a small local state file (makes re-runs safe).
const stateFile = join(process.cwd(), ".orderrestro", "seeded-menu.json");
// Also read what the website already shows (needs ORDERRESTRO_API_KEY + ORDERRESTRO_LOCATION_ID, e.g. from ./.env), so a re-run from another folder does not duplicate.
function envFile(f) { const o = {}; if (existsSync(f)) for (const l of readFileSync(f, "utf8").split("\n")) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m) o[m[1]] = m[2]; } return o; }
const siteEnv = { ...envFile(join(process.cwd(), ".env")), ...process.env };
const live = { categories: {}, items: new Set() };
if (siteEnv.ORDERRESTRO_API_KEY && siteEnv.ORDERRESTRO_URL) {
  const r = await fetch(`${siteEnv.ORDERRESTRO_URL.replace(/\/$/, "")}/api/v1/integrations/locations/${branchId}/menu`, { headers: { Authorization: `Bearer ${siteEnv.ORDERRESTRO_API_KEY}` } }).catch(() => null);
  if (r?.ok) for (const c of (await r.json()).categories ?? []) { live.categories[c.name.toLowerCase()] = c.id; for (const i of c.items ?? []) live.items.add(`${c.name}/${i.name}`.toLowerCase()); }
}
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { categories: {}, items: [] };
const save = () => { mkdirSync(dirname(stateFile), { recursive: true }); writeFileSync(stateFile, JSON.stringify(state, null, 1)); };
let made = 0, skipped = 0;
for (const [ci, cat] of menu.categories.entries()) {
  let id = state.categories[cat.name] ?? live.categories[cat.name.toLowerCase()];
  if (!id) { id = (await call("create_menu_category", { branchId, name: cat.name, sortOrder: ci })).id; state.categories[cat.name] = id; save(); }
  for (const it of cat.items) {
    const key = `${cat.name}/${it.name}`;
    if (state.items.includes(key) || live.items.has(key.toLowerCase())) { skipped++; continue; }
    await call("create_menu_item", {
      branchId, categoryId: id, name: it.name, price: it.price, isVeg: it.isVeg ?? true,
      ...(it.description ? { description: it.description } : {}),
      ...(it.image && imageBase ? { imageUrl: it.image.startsWith("http") ? it.image : imageBase + it.image } : {}),
    });
    state.items.push(key); save(); made++;
  }
}
console.log(JSON.stringify({ ok: true, createdItems: made, skippedExisting: skipped }));
