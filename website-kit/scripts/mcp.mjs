#!/usr/bin/env node
/**
 * mcp.mjs - call the restaurant's MCP server from the command line, without any MCP client set up.
 * Reads ORDERRESTRO_URL and ORDERRESTRO_MCP_KEY from the environment or from .orderrestro/credentials.env.
 *
 *   node mcp.mjs tools                          # list tools
 *   node mcp.mjs call list_locations
 *   node mcp.mjs call create_menu_category '{"branchId":"...","name":"Starters"}'
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

for (const f of [join(process.cwd(), ".orderrestro", "credentials.env")]) {
  if (existsSync(f)) for (const l of readFileSync(f, "utf8").split("\n")) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
}
const url = (process.env.ORDERRESTRO_URL || "").replace(/\/$/, "");
const key = process.env.ORDERRESTRO_MCP_KEY;
if (!url || !key) { console.error("Set ORDERRESTRO_URL and ORDERRESTRO_MCP_KEY (or run from the folder that has .orderrestro/credentials.env)."); process.exit(1); }

export async function rpc(method, params) {
  const res = await fetch(`${url}/api/v1/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  const data = text.startsWith("event:") || text.includes("\ndata:") ? JSON.parse(text.split("\n").find((l) => l.startsWith("data:")).slice(5)) : JSON.parse(text);
  if (data.error) throw new Error(data.error.message);
  return data.result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, tool, json] = process.argv.slice(2);
  if (cmd === "tools") {
    const r = await rpc("tools/list", {});
    for (const t of r.tools) console.log(`${t.name}\t${(t.description || "").split("\n")[0]}`);
  } else if (cmd === "call" && tool) {
    const r = await rpc("tools/call", { name: tool, arguments: json ? JSON.parse(json) : {} });
    const text = r.content?.map((c) => c.text).join("\n") ?? JSON.stringify(r);
    if (r.isError) { console.error(text); process.exit(1); }
    console.log(text);
  } else { console.error("Usage: node mcp.mjs tools | call <tool> ['<json args>']"); process.exit(1); }
}
