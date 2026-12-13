/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await -- hand-built Prisma fakes */
import {
  ingredientUpdateSchema,
  supplierUpdateSchema,
} from '@estiasipos-restaurant/types';
import { InventoryService } from './inventory.service';

type Captured = { data: Record<string, unknown> };

function setup() {
  const captured: Captured[] = [];
  const prisma: any = {
    ingredient: {
      findFirst: jest.fn(async ({ where }: any) =>
        where.id === 'ing1' ? { id: 'ing1', branchId: where.branchId } : null,
      ),
      update: jest.fn(async (args: any) => {
        captured.push(args);
        return { id: 'ing1' };
      }),
    },
    supplier: {
      findFirst: jest.fn(async ({ where }: any) =>
        where.id === 'sup1' ? { id: 'sup1', branchId: where.branchId } : null,
      ),
      update: jest.fn(async (args: any) => {
        captured.push(args);
        return { id: 'sup1' };
      }),
    },
  };
  const svc = new InventoryService(prisma, {} as never);
  return { svc, captured };
}

const keysOf = (data: Record<string, unknown>) => Object.keys(data).sort();

describe('ingredient update - mass-assignment guard', () => {
  it('the update schema strips branchId, currentStock and costPerUnit', () => {
    const parsed = ingredientUpdateSchema.parse({
      name: 'Flour',
      // Attacker-supplied columns Prisma would otherwise write:
      branchId: 'other-branch',
      currentStock: 999999,
      costPerUnit: 0,
      version: 42,
    });
    expect(parsed).toEqual({ name: 'Flour' });
    expect('branchId' in parsed).toBe(false);
    expect('currentStock' in parsed).toBe(false);
    expect('costPerUnit' in parsed).toBe(false);
  });

  it('the service only ever writes editable columns, even when handed extra keys', async () => {
    const { svc, captured } = setup();
    // Bypass the pipe on purpose: this is exactly the old attack payload.
    await svc.updateIngredient('b1', 'ing1', {
      name: 'Flour',
      branchId: 'other-branch',
      currentStock: 999999,
      costPerUnit: 0,
    } as never);
    const data = captured[0].data;
    expect(keysOf(data)).toEqual(['name']);
    expect(data.branchId).toBeUndefined();
    expect(data.currentStock).toBeUndefined();
    expect(data.costPerUnit).toBeUndefined();
  });

  it('still applies every field a client may legitimately change', async () => {
    const { svc, captured } = setup();
    await svc.updateIngredient('b1', 'ing1', {
      name: 'Flour',
      reorderLevel: 5,
      isActive: false,
      storageLocation: 'Dry store',
      conversions: [{ unit: 'G', per: 1000 }],
    });
    const data = captured[0].data;
    expect(data.name).toBe('Flour');
    expect(data.reorderLevel).toBe(5);
    expect(data.isActive).toBe(false);
    expect(data.storageLocation).toBe('Dry store');
    expect(data.conversions).toEqual([{ unit: 'G', per: 1000 }]);
  });

  it('does not reset omitted fields (no schema defaults on update)', async () => {
    const { svc, captured } = setup();
    await svc.updateIngredient('b1', 'ing1', { name: 'Renamed' });
    // Only the field actually sent is written; reorderLevel/conversions/isActive
    // must not be pushed back to their create-time defaults.
    expect(keysOf(captured[0].data)).toEqual(['name']);
  });

  it('rejects two conversions to the same unit', () => {
    const res = ingredientUpdateSchema.safeParse({
      unit: 'KG',
      conversions: [
        { unit: 'G', per: 1000 },
        { unit: 'G', per: 2000 },
      ],
    });
    expect(res.success).toBe(false);
  });
});

describe('supplier update - mass-assignment guard', () => {
  it('the update schema strips branchId', () => {
    const parsed = supplierUpdateSchema.parse({
      name: 'Acme',
      branchId: 'other-branch',
    });
    expect(parsed).toEqual({ name: 'Acme' });
  });

  it('the service only writes contact columns, never branchId', async () => {
    const { svc, captured } = setup();
    await svc.updateSupplier('b1', 'sup1', {
      name: 'Acme',
      email: 'a@b.c',
      branchId: 'other-branch',
    } as never);
    expect(keysOf(captured[0].data)).toEqual(['email', 'name']);
    expect(captured[0].data.branchId).toBeUndefined();
  });
});
