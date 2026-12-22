import { json, type ToolDef } from './mcp-core';
import {
  compactToolDefs,
  MAX_OUTPUT_CHARS,
  runCompactTool,
  searchTools,
  shape,
} from './mcp-compact';

const tool = (name: string, readOnly: boolean): ToolDef => ({
  name,
  title: name.replace(/_/g, ' '),
  description: `${name} description`,
  inputSchema: { type: 'object' },
  readOnly,
  handler: () => Promise.resolve(json({})),
});

const tools = [
  tool('list_low_stock', true),
  tool('list_orders', true),
  tool('refund_order', false),
];

const textOf = (r: { content: unknown[] }) =>
  (r.content[0] as { text: string }).text;

describe('compact MCP mode', () => {
  const execute = jest.fn(() => Promise.resolve(json([{ id: 1, name: 'a' }])));
  beforeEach(() => execute.mockClear());
  const run = (name: string, args: Record<string, unknown>) =>
    runCompactTool(tools, execute, name, args);

  it('offers three tools and marks only write as destructive', () => {
    const defs = compactToolDefs(tools);
    expect(defs.map((d) => d.name)).toEqual(['find_tools', 'read', 'write']);
    expect(defs.map((d) => d.annotations.readOnlyHint)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('finds tools by words, plural or not', () => {
    expect(searchTools(tools, 'low stocks')[0].name).toBe('list_low_stock');
    expect(searchTools(tools, 'zzz')).toEqual([]);
  });

  it('returns schemas by exact name only for tools the key has', async () => {
    const r = await run('find_tools', { names: ['refund_order', 'secret'] });
    expect(
      (JSON.parse(textOf(r)) as { name: string }[]).map((t) => t.name),
    ).toEqual(['refund_order']);
  });

  it('never changes data through read', async () => {
    const r = await run('read', { calls: [{ name: 'refund_order' }] });
    expect(r.isError).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('sends reads away from write', async () => {
    expect((await run('write', { name: 'list_orders' })).isError).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs a write through the normal execution path', async () => {
    await run('write', { name: 'refund_order', arguments: { orderId: 'o1' } });
    expect(execute).toHaveBeenCalledWith('refund_order', { orderId: 'o1' });
  });

  it('limits the batch size', async () => {
    const calls = Array.from({ length: 6 }, () => ({ name: 'list_orders' }));
    expect((await run('read', { calls })).isError).toBe(true);
    expect((await run('read', { calls: [] })).isError).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });

  it('keeps only the asked-for fields', async () => {
    const r = await run('read', {
      calls: [{ name: 'list_orders', fields: ['name', 'constructor'] }],
    });
    expect(JSON.parse(textOf(r))).toEqual([
      { name: 'list_orders', data: [{ name: 'a' }] },
    ]);
  });

  it('trims lists and wrapped lists and says how many there were', () => {
    expect(shape([1, 2, 3], undefined, 2)).toEqual({ total: 3, rows: [1, 2] });
    expect(shape({ title: 't', rows: [1, 2] }, undefined, 1)).toEqual({
      title: 't',
      rows: { total: 2, rows: [1] },
    });
  });

  it('cuts off an oversized reply', async () => {
    execute.mockResolvedValueOnce(json('x'.repeat(MAX_OUTPUT_CHARS * 2)));
    const r = await run('read', { calls: [{ name: 'list_orders' }] });
    expect(textOf(r).length).toBeLessThan(MAX_OUTPUT_CHARS + 200);
    expect(textOf(r)).toContain('truncated');
  });
});
