/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- jest mock calls are untyped by design */
import { ForbiddenException } from '@nestjs/common';
import type { SessionUser } from '@nodedr-restaurant/types';
import { McpInventoryTools } from './mcp-inventory-tools';
import { McpToolsBuilder } from './mcp-tools.builder';

describe('MCP inventory tools (read-only)', () => {
  const access = { assertAccess: jest.fn().mockResolvedValue(undefined) };
  const rows = Array.from({ length: 250 }, (_, i) => ({ id: `i${i}` }));
  const inventory = {
    listIngredients: jest.fn().mockResolvedValue(rows),
    lowStockIngredients: jest.fn().mockResolvedValue([{ id: 'low' }]),
    listSuppliers: jest.fn().mockResolvedValue([]),
  };
  const tools = new McpInventoryTools(access as never, inventory as never);
  const none = {} as never;
  const builder = new McpToolsBuilder(
    none, // prisma
    access as never,
    ...(Array(12).fill(none) as [
      never,
      never,
      never,
      never,
      never,
      never,
      never,
      never,
      never,
      never,
      never,
      never,
    ]), // services
    undefined, // order tools
    undefined, // audit
    tools,
  );
  const actor = (permissions: string[]) =>
    ({
      id: 'u1',
      restaurantId: 'r1',
      roleName: 'MANAGER',
      permissions,
    }) as unknown as SessionUser;

  beforeEach(() => jest.clearAllMocks());

  it('are read-only, need inventory.manage, and do not clash with other tool names', () => {
    const all = builder.toolDefs(actor([]));
    const names = all.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of ['list_stock_items', 'list_low_stock', 'list_suppliers']) {
      const t = all.find((d) => d.name === n)!;
      expect(t.readOnly).toBe(true);
      expect(t.requiredPermission).toBe('inventory.manage');
    }
  });

  it('refuses a caller without inventory.manage and never touches stock', async () => {
    const r = await builder.execute(actor(['menu.view']), 'list_stock_items', {
      branchId: 'b1',
    });
    expect(JSON.stringify(r)).toMatch(/Missing permission/);
    expect(inventory.listIngredients).not.toHaveBeenCalled();
  });

  it('caps a long list at 200 rows and says it was truncated', async () => {
    const r = await builder.execute(
      actor(['inventory.manage']),
      'list_stock_items',
      { branchId: 'b1' },
    );
    const body = JSON.parse(
      (r as { content: { text: string }[] }).content[0].text,
    );
    expect(body).toMatchObject({ count: 250, truncated: true });
    expect(body.items).toHaveLength(200);
  });

  it('checks the caller may use the branch', async () => {
    access.assertAccess.mockRejectedValueOnce(new ForbiddenException('nope'));
    const r = await builder.execute(
      actor(['inventory.manage']),
      'list_low_stock',
      { branchId: 'other' },
    );
    expect(JSON.stringify(r)).toMatch(/nope|Forbidden/i);
    expect(inventory.lowStockIngredients).not.toHaveBeenCalled();
  });
});
