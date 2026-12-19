import { DashboardService } from './dashboard.service';

/**
 * BSI-BUGHUNT-2026-12-19 (Medium): getTrends waste cost is inventory data and
 * must only be queried/returned with inventory.manage; other viewers get a
 * zeroed series, never the waste amounts.
 */

const makePrisma = () => ({
  order: {
    findMany: () =>
      Promise.resolve([{ totalAmount: 100, billedAt: new Date() }]),
  },
  wasteLog: {
    findMany: () =>
      Promise.resolve([
        { quantity: 2, unitCostAtWaste: 3.5, createdAt: new Date() },
      ]),
  },
});

const svc = new DashboardService(makePrisma() as never);

describe('getTrends waste gate (BSI-BUGHUNT-2026-12-19 Medium)', () => {
  it('returns real waste costs with inventory.manage', async () => {
    const r = await svc.getTrends('b1', 7, [
      'dashboard.sales.view',
      'inventory.manage',
    ]);
    const total = r.waste.reduce((a, d) => a + d.cost, 0);
    expect(total).toBe(7);
  });

  it('zeros the waste series without inventory.manage', async () => {
    const r = await svc.getTrends('b1', 7, ['dashboard.sales.view']);
    expect(r.waste.every((d) => d.cost === 0)).toBe(true);
  });
});
