import { Injectable } from '@nestjs/common';
import type { SessionUser } from '@nodedr-restaurant/types';
import { BranchAccessService } from '../common/services/branch-access.service';
import { InventoryService } from '../modules/inventory/inventory.service';
import { json, type Args, type ToolDef } from './mcp-core';

const MAX_LIST = 200;

/**
 * Read-only stock tools. Each requires `inventory.manage`, the same permission as the
 * matching REST route, so an assistant sees exactly what that staff member sees on the
 * Inventory screen. Writes (purchases, counts, wastage, journal) are deliberately not here yet.
 */
@Injectable()
export class McpInventoryTools {
  constructor(
    private readonly branchAccess: BranchAccessService,
    private readonly inventory: InventoryService,
  ) {}

  defs(actor: SessionUser): ToolDef[] {
    const branch = async (args: Args) => {
      const branchId = args.string('branchId');
      await this.branchAccess.assertAccess(actor.restaurantId, branchId);
      return branchId;
    };
    const props = {
      type: 'object' as const,
      properties: { branchId: { type: 'string', description: 'Location id' } },
      required: ['branchId'],
    };
    const capped = <T>(rows: T[]) => ({
      count: rows.length,
      truncated: rows.length > MAX_LIST,
      items: rows.slice(0, MAX_LIST),
    });

    return [
      {
        name: 'list_stock_items',
        title: 'List stock items',
        description:
          'Stock items (ingredients and supplies) of one location with on-hand quantity, unit, reorder level and cost. Up to 200 rows.',
        inputSchema: props,
        readOnly: true,
        requiredPermission: 'inventory.manage',
        handler: async (args) =>
          json(
            capped(await this.inventory.listIngredients(await branch(args))),
          ),
      },
      {
        name: 'list_low_stock',
        title: 'List low-stock items',
        description:
          'Stock items at or below their reorder level at one location, the ones to buy next. trackedItems is how many stock items exist: 0 means stock is not being tracked, not that nothing is low.',
        inputSchema: props,
        readOnly: true,
        requiredPermission: 'inventory.manage',
        handler: async (args) => {
          const branchId = await branch(args);
          return json({
            trackedItems: (await this.inventory.listIngredients(branchId))
              .length,
            ...capped(await this.inventory.lowStockIngredients(branchId)),
          });
        },
      },
      {
        name: 'list_suppliers',
        title: 'List suppliers',
        description: 'Suppliers set up at one location.',
        inputSchema: props,
        readOnly: true,
        requiredPermission: 'inventory.manage',
        handler: async (args) =>
          json(capped(await this.inventory.listSuppliers(await branch(args)))),
      },
    ];
  }
}
