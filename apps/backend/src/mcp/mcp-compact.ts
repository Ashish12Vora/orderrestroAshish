import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { errorResult, type ToolDef } from './mcp-core';

/**
 * Compact MCP mode (`/api/v1/mcp/compact`): three tools in front of the full
 * catalog, so a client does not load every schema into the model before the
 * first question. No generated code runs on the server. Every inner call goes
 * through the same `execute` path as the standard endpoint, so permissions,
 * branch isolation, validation and the audit trail are unchanged.
 */

export const MAX_READS = 5;
export const MAX_MATCHES = 8;
export const MAX_OUTPUT_CHARS = 60_000;

export const COMPACT_INSTRUCTIONS =
  'This server has many tools behind three: find_tools gives the argument schema of a tool, read runs up to ' +
  `${MAX_READS} read-only tools in one call (use fields and limit to fetch only what you need), ` +
  'write runs one tool that changes data. Most tools need a branchId from list_locations.';

type Executor = (
  name: string,
  args: Record<string, unknown>,
) => Promise<CallToolResult>;

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2)
    .map((w) => w.replace(/s$/, ''));

/** Best matches first: a hit in the name counts most, then title, then description. */
export function searchTools(tools: ToolDef[], query: string): ToolDef[] {
  const terms = words(query);
  return tools
    .map((tool) => {
      const name = words(tool.name);
      const title = words(tool.title);
      const description = words(tool.description);
      let score = 0;
      for (const term of terms) {
        if (name.includes(term)) score += 4;
        if (title.includes(term)) score += 2;
        if (description.includes(term)) score += 1;
      }
      return { tool, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MATCHES)
    .map((r) => r.tool);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Trims a result to the asked-for fields and row count. A list is trimmed row
 * by row; a wrapper such as a report ({ columns, rows }) has its `rows` or
 * `items` list trimmed and keeps the rest.
 */
export function shape(
  data: unknown,
  fields: string[] | undefined,
  limit: number | undefined,
): unknown {
  const pick = (v: unknown) =>
    fields && isRecord(v)
      ? Object.fromEntries(
          fields.filter((f) => Object.hasOwn(v, f)).map((f) => [f, v[f]]),
        )
      : v;
  if (Array.isArray(data)) {
    const rows = data.slice(0, limit ?? data.length).map(pick);
    return rows.length < data.length ? { total: data.length, rows } : rows;
  }
  if (isRecord(data)) {
    const listKey = ['rows', 'items'].find((k) => Array.isArray(data[k]));
    if (listKey) {
      return { ...data, [listKey]: shape(data[listKey], fields, limit) };
    }
    return pick(data);
  }
  return data;
}

const textOf = (result: CallToolResult) => {
  const first = result.content[0];
  return first?.type === 'text' ? first.text : '';
};

const reply = (text: string, isError?: boolean): CallToolResult => ({
  content: [
    {
      type: 'text',
      text:
        text.length > MAX_OUTPUT_CHARS
          ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n[truncated: ask for fewer fields, a limit or a narrower date range]`
          : text,
    },
  ],
  ...(isError ? { isError: true } : {}),
});

const signature = (t: ToolDef) => ({
  name: t.name,
  description: t.description,
  readOnly: t.readOnly,
  inputSchema: t.inputSchema,
});

// The everyday reads, spelled out so they need no find_tools round trip.
const COMMON_READS: Record<string, string> = {
  list_locations: '()',
  dashboard_summary: '(branchId) today',
  run_report:
    '(branchId, report: sales-daily|sales-by-item|popular-items|slow-movers|payment-methods|peak-hours, from, to as YYYY-MM-DD)',
  list_low_stock: '(branchId)',
  list_open_orders: '(branchId)',
  list_menu: '(branchId)',
};

/** `tools` must already be filtered to what the caller's key may use. */
export function compactToolDefs(tools: ToolDef[]) {
  const names = tools.map((t) => t.name).join(', ');
  const common = tools
    .filter((t) => Object.hasOwn(COMMON_READS, t.name))
    .map((t) => `${t.name}${COMMON_READS[t.name]}`)
    .join('; ');
  return [
    {
      name: 'find_tools',
      title: 'Find tools',
      description: `Argument schemas of tools. Pass names (exact) or query (words). Available: ${names}`,
      inputSchema: {
        type: 'object' as const,
        properties: {
          names: { type: 'array', items: { type: 'string' } },
          query: { type: 'string' },
        },
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    {
      name: 'read',
      title: 'Run read-only tools',
      description:
        `Run 1-${MAX_READS} read-only tools. fields keeps only those keys per row; limit caps rows.` +
        (common ? ` Call these directly: ${common}.` : ''),
      inputSchema: {
        type: 'object' as const,
        properties: {
          calls: {
            type: 'array',
            maxItems: MAX_READS,
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                arguments: { type: 'object' },
                fields: { type: 'array', items: { type: 'string' } },
                limit: { type: 'integer', minimum: 1 },
              },
              required: ['name'],
            },
          },
        },
        required: ['calls'],
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    {
      name: 'write',
      title: 'Run a tool that changes data',
      description:
        'Run one tool that creates, changes or deletes data or records money. Check with the person first.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          name: { type: 'string' },
          arguments: { type: 'object' },
        },
        required: ['name'],
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      },
    },
  ];
}

export async function runCompactTool(
  tools: ToolDef[],
  execute: Executor,
  name: string,
  args: Record<string, unknown>,
): Promise<CallToolResult> {
  if (name === 'find_tools') {
    const names = Array.isArray(args.names) ? args.names : [];
    const query = typeof args.query === 'string' ? args.query : '';
    const found = names.length
      ? tools.filter((t) => names.includes(t.name)).slice(0, MAX_MATCHES)
      : searchTools(tools, query);
    return reply(JSON.stringify(found.map(signature)));
  }

  if (name === 'write') {
    const target = typeof args.name === 'string' ? args.name : '';
    if (tools.find((t) => t.name === target)?.readOnly) {
      return errorResult(new Error(`"${target}" only reads: use read`));
    }
    return execute(target, isRecord(args.arguments) ? args.arguments : {});
  }

  if (name === 'read') {
    const calls = Array.isArray(args.calls) ? (args.calls as unknown[]) : [];
    if (calls.length < 1 || calls.length > MAX_READS) {
      return errorResult(new Error(`"calls" needs 1-${MAX_READS} entries`));
    }
    const results: unknown[] = [];
    let failed = 0;
    for (const raw of calls) {
      const call = isRecord(raw) ? raw : {};
      const target = typeof call.name === 'string' ? call.name : '';
      const tool = tools.find((t) => t.name === target);
      if (tool && !tool.readOnly) {
        failed++;
        results.push({
          name: target,
          error: 'This changes data: use write',
        });
        continue;
      }
      const result = await execute(
        target,
        isRecord(call.arguments) ? call.arguments : {},
      );
      if (result.isError) {
        failed++;
        results.push({ name: target, error: textOf(result) });
        continue;
      }
      const fields = Array.isArray(call.fields)
        ? call.fields.filter((f): f is string => typeof f === 'string')
        : undefined;
      const limit =
        typeof call.limit === 'number' && call.limit >= 1
          ? Math.floor(call.limit)
          : undefined;
      let data: unknown = textOf(result);
      try {
        data = JSON.parse(textOf(result));
      } catch {
        // plain text result: passed through as it is
      }
      results.push({ name: target, data: shape(data, fields, limit) });
    }
    return reply(JSON.stringify(results), failed === calls.length);
  }

  return errorResult(new Error(`Unknown tool "${name}"`));
}
