import type { SessionUser } from '@nodedr-restaurant/types';
import { McpToolsBuilder } from './mcp-tools.builder';

describe('shared MCP execution authorization', () => {
  const actor = {
    restaurantId: 'restaurant-1',
    permissions: [],
  } as unknown as SessionUser;
  const access = { assertAccess: jest.fn().mockResolvedValue(undefined) };
  const dashboard = { getSummary: jest.fn().mockResolvedValue({ total: 12 }) };
  const builder = new McpToolsBuilder(
    {} as never,
    access as never,
    {} as never,
    {} as never,
    dashboard as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('refuses execution before calling the service when permission is absent', async () => {
    const result = await builder.execute(actor, 'dashboard_summary', {
      branchId: 'b1',
    });
    expect(result.isError).toBe(true);
    expect(access.assertAccess).not.toHaveBeenCalled();
    expect(dashboard.getSummary).not.toHaveBeenCalled();
  });

  it('checks branch access before executing an authorized tool', async () => {
    const authorized = {
      ...actor,
      permissions: ['dashboard.sales.view'],
    };
    access.assertAccess.mockRejectedValueOnce(new Error('Branch denied'));
    const denied = await builder.execute(authorized, 'dashboard_summary', {
      branchId: 'other',
    });
    expect(denied.isError).toBe(true);
    expect(dashboard.getSummary).not.toHaveBeenCalled();
    const allowed = await builder.execute(authorized, 'dashboard_summary', {
      branchId: 'b1',
    });
    expect(allowed.isError).toBeUndefined();
    expect(access.assertAccess).toHaveBeenCalledWith('restaurant-1', 'b1');
    expect(dashboard.getSummary).toHaveBeenCalledWith('b1');
  });

  it('rejects unknown or partially matching tool names', async () => {
    expect((await builder.execute(actor, 'dashboard')).isError).toBe(true);
  });

  // A tool that writes two domains must require both permissions: an explicit
  // inventory.manage denial must not be bypassed through a menu.manage grant.
  describe('multi-permission tools', () => {
    const tx = {
      menuItem: {
        findMany: () => Promise.resolve([]),
        updateMany: () => Promise.resolve({}),
      },
      ingredient: {
        findFirst: () => Promise.resolve(null),
        create: () => Promise.resolve({}),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    };
    const makeBuilder = () =>
      new McpToolsBuilder(
        prisma as never,
        access as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
    const withPerms = (permissions: string[]) =>
      ({ restaurantId: 'restaurant-1', permissions }) as unknown as SessionUser;

    it('refuses a stock-creating menu tool without inventory.manage', async () => {
      const result = await makeBuilder().execute(
        withPerms(['menu.manage']),
        'clean_menu_and_create_stock',
        { branchId: 'b1', itemNames: ['Salt'] },
      );
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('inventory.manage');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('runs it when both menu.manage and inventory.manage are held', async () => {
      const result = await makeBuilder().execute(
        withPerms(['menu.manage', 'inventory.manage']),
        'clean_menu_and_create_stock',
        { branchId: 'b1', itemNames: ['Salt'] },
      );
      expect(result.isError).toBeUndefined();
      expect(prisma.$transaction).toHaveBeenCalled();
    });
  });
});
