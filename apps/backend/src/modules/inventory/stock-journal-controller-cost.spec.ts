/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/require-await -- hand-built service fakes */
import { StockJournalController } from './stock-journal.controller';

// A kitchen user records batches (production.record) but does not hold
// production.report, so must not receive the stored cost figures.
const cook = {
  id: 'u-cook',
  restaurantId: 'r1',
  name: 'Cook',
  roleId: 'role-cook',
  roleName: 'KITCHEN_STAFF',
  permissions: [
    'kds.manage',
    'orders.accept',
    'production.record',
    'production.post',
  ],
};

const manager = {
  ...cook,
  id: 'u-mgr',
  roleName: 'RESTAURANT_MANAGER',
  permissions: [...cook.permissions, 'production.report'],
};

const storedEntry = () => ({
  id: 'pe1',
  entryNo: 'PR-001',
  status: 'POSTED',
  ingredientCost: '12.50',
  additionalCost: '2.00',
  totalCost: '14.50',
  unitCost: '1.45',
  costs: [{ category: 'Gas', amount: '2.00', included: true }],
  lines: [
    {
      role: 'INPUT',
      ingredientId: 'i1',
      quantity: '5',
      unitRate: '2.50',
      lineCost: '12.50',
    },
  ],
});

function controller() {
  const production: any = {
    list: jest.fn(async () => [storedEntry()]),
    get: jest.fn(async () => storedEntry()),
    report: jest.fn(async () => ({ entryCount: 1, entries: [storedEntry()] })),
    create: jest.fn(async () => storedEntry()),
    updateDraft: jest.fn(async () => storedEntry()),
    post: jest.fn(async () => storedEntry()),
    void: jest.fn(async () => storedEntry()),
    correct: jest.fn(async () => storedEntry()),
  };
  const c: any = Object.create(StockJournalController.prototype);
  c.production = production;
  c.branchAccess = { assertAccess: jest.fn(async () => undefined) };
  c.prisma = {};
  return { c, production };
}

describe('stock journal production routes hide cost from non-reporters', () => {
  it('GET /production nulls cost for a cook', async () => {
    const { c } = controller();
    const rows = await c.listProduction(cook, 'b1', {});
    expect(rows[0].totalCost).toBeNull();
    expect(rows[0].ingredientCost).toBeNull();
    expect(rows[0].unitCost).toBeNull();
    expect(rows[0].lines[0].lineCost).toBeNull();
  });

  it('GET /production/:id nulls cost for a cook', async () => {
    const { c } = controller();
    const e = await c.getProduction(cook, 'b1', 'pe1');
    expect(e.totalCost).toBeNull();
  });

  it('GET /production/report nulls cost on its entries for a cook', async () => {
    const { c } = controller();
    const r = await c.report(cook, 'b1', {});
    expect(r.entries[0].totalCost).toBeNull();
  });

  it('the create/post/void/correct responses are hidden too', async () => {
    const { c } = controller();
    expect(
      (
        await c.createProduction(cook, 'b1', {
          inputs: [{ ingredientId: 'i1', quantity: 1, unit: 'KG' }],
          outputs: [{ ingredientId: 'i2', quantity: 1, unit: 'KG' }],
        })
      ).totalCost,
    ).toBeNull();
    expect((await c.postProduction(cook, 'b1', 'pe1')).totalCost).toBeNull();
    expect(
      (await c.voidProduction(cook, 'b1', 'pe1', { reason: 'wrong' }))
        .totalCost,
    ).toBeNull();
  });

  it('a manager holding production.report still sees every cost figure', async () => {
    const { c } = controller();
    const e = await c.getProduction(manager, 'b1', 'pe1');
    expect(e.totalCost).toBe('14.50');
    expect(e.unitCost).toBe('1.45');
    expect(e.lines[0].lineCost).toBe('12.50');
  });
});
