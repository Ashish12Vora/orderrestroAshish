#!/usr/bin/env node
// Compares what the standard and compact MCP endpoints put in a model's context.
//   ORDERRESTRO_URL=http://localhost:4001 ORDERRESTRO_MCP_KEY=... node scripts/mcp-token-compare.mjs
// Read-only: it only lists tools and runs report/dashboard/stock reads.
// Token counts are ESTIMATES: with the `gpt-tokenizer` package installed it
// uses o200k_base, otherwise characters / 4. Real usage depends on your model.

const base = process.env.ORDERRESTRO_URL?.replace(/\/$/, '');
const key = process.env.ORDERRESTRO_MCP_KEY;
if (!base || !key) {
  console.error('Set ORDERRESTRO_URL and ORDERRESTRO_MCP_KEY');
  process.exit(1);
}

let count = (text) => Math.ceil(text.length / 4);
let tokenizer = 'characters / 4';
try {
  ({ countTokens: count } = await import(process.env.TOKENIZER_PATH ?? 'gpt-tokenizer'));
  tokenizer = 'o200k_base (gpt-tokenizer)';
} catch {
  // optional dependency
}

async function rpc(path, method, params) {
  const res = await fetch(`${base}/api/v1/mcp${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const text = await res.text();
  const data = text.includes('data:')
    ? text.split('\n').filter((l) => l.startsWith('data:')).pop().slice(5)
    : text;
  return JSON.parse(data).result;
}

const call = async (path, name, args) => {
  const started = performance.now();
  const result = await rpc(path, 'tools/call', { name, arguments: args });
  return { text: result.content[0].text, ms: performance.now() - started, error: !!result.isError };
};

const locations = JSON.parse((await call('', 'list_locations', {})).text);
const branchId = locations[0].id;
const today = new Date().toISOString().slice(0, 10);
const range = { branchId, from: `${today.slice(0, 4)}-01-01`, to: today };
const tasks = {
  "Today's summary": [['dashboard_summary', { branchId }]],
  'Five popular items': [['run_report', { ...range, report: 'popular-items' }]],
  'Low stock': [['list_low_stock', { branchId }]],
  'Combined (3 reads)': [
    ['dashboard_summary', { branchId }],
    ['run_report', { ...range, report: 'popular-items' }],
    ['list_low_stock', { branchId }],
  ],
};

console.log(`Tokenizer: ${tokenizer}\n`);
for (const [label, path] of [['standard', ''], ['compact', '/compact']]) {
  const { tools } = await rpc(path, 'tools/list');
  console.log(`${label}: ${tools.length} tools, ${count(JSON.stringify(tools))} tokens of tool definitions`);
}

console.log('\nResult tokens per task (arguments + results, without tool definitions):');
for (const [task, calls] of Object.entries(tasks)) {
  let standard = 0;
  let standardMs = 0;
  for (const [name, args] of calls) {
    const r = await call('', name, args);
    if (r.error) throw new Error(`${name}: ${r.text}`);
    standard += count(JSON.stringify(args)) + count(r.text);
    standardMs += r.ms;
  }
  const batch = {
    calls: calls.map(([name, args]) => ({
      name,
      arguments: args,
      ...(name === 'run_report' ? { limit: 5 } : {}),
    })),
  };
  const r = await call('/compact', 'read', batch);
  if (r.error) throw new Error(r.text);
  const compact = count(JSON.stringify(batch)) + count(r.text);
  console.log(
    `  ${task}: standard ${standard} (${calls.length} call(s), ${standardMs.toFixed(0)} ms), compact ${compact} (1 call, ${r.ms.toFixed(0)} ms)`,
  );
}
