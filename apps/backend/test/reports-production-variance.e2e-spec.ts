// Real PostgreSQL regression: REPORTS_E2E=1 DATABASE_URL=... pnpm exec jest
// --config test/jest-e2e.json --runInBand reports-production-variance
import { randomUUID } from 'crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { BranchTimeService } from '../src/common/services/branch-time.service';
import { ReportsService } from '../src/modules/reports/reports.service';
import { renderReport, buildXlsx } from '../src/modules/reports/export';
import ExcelJS from 'exceljs';

const run = process.env.REPORTS_E2E ? describe : describe.skip;

run('Production variance: complete historical quantities (PostgreSQL)', () => {
  const db = new PrismaService();
  const report = new ReportsService(db, new BranchTimeService(db), {} as never);
  const tag = randomUUID();
  const restaurantId = `variance-${tag}`;
  const branchId = `variance-main-${tag}`;
  const otherBranchId = `variance-other-${tag}`;
  const flourId = `variance-flour-${tag}`;
  const milkId = `variance-milk-${tag}`;
  const spiceId = `variance-spice-${tag}`;
  const productId = `variance-product-${tag}`;
  const from = '2026-12-01';
  const to = '2026-12-01';

  beforeAll(async () => {
    await db.$connect();
    await db.restaurant.create({
      data: {
        id: restaurantId,
        name: 'Variance test',
        timezone: 'America/Sao_Paulo',
      },
    });
    await db.branch.createMany({
      data: [
        { id: branchId, restaurantId, name: 'Main' },
        { id: otherBranchId, restaurantId, name: 'Other' },
      ],
    });
    await db.ingredient.createMany({
      data: [
        { id: flourId, branchId, name: 'Flour', unit: 'KG' },
        { id: milkId, branchId, name: 'Milk', unit: 'L' },
        { id: spiceId, branchId, name: 'Spice', unit: 'KG' },
        {
          id: productId,
          branchId,
          name: 'Prepared product',
          unit: 'KG',
          kind: 'PREPARED',
        },
      ],
    });
    // 2,001 posted vouchers within one branch-local day. The final voucher
    // must be included even though the old query stopped at 2,000.
    await db.productionEntry.createMany({
      data: Array.from({ length: 2001 }, (_, i) => ({
        id: `${tag}-${i}`,
        branchId,
        entryNo: String(i).padStart(4, '0'),
        status: 'POSTED' as const,
        producedAt: new Date('2026-12-01T12:00:00Z'),
        createdById: 'fixture',
      })),
    });
    await db.productionLine.createMany({
      data: Array.from({ length: 2001 }, (_, i) => ({
        entryId: `${tag}-${i}`,
        role: 'INPUT' as const,
        ingredientId: flourId,
        enteredQuantity: 1,
        enteredUnit: 'KG' as const,
        quantity: 1,
        expectedQuantity: 1,
      })),
    });
    // One ingredient with incomplete history and one below money precision.
    await db.productionLine.createMany({
      data: [
        {
          entryId: `${tag}-0`,
          role: 'INPUT',
          ingredientId: milkId,
          enteredQuantity: 10,
          enteredUnit: 'L',
          quantity: 10,
          expectedQuantity: 10,
        },
        {
          entryId: `${tag}-1`,
          role: 'INPUT',
          ingredientId: milkId,
          enteredQuantity: 5,
          enteredUnit: 'L',
          quantity: 5,
          expectedQuantity: null,
        },
        {
          entryId: `${tag}-0`,
          role: 'INPUT',
          ingredientId: spiceId,
          enteredQuantity: '0.004',
          enteredUnit: 'KG',
          quantity: '0.004',
          expectedQuantity: '0.003',
        },
      ],
    });
    // Query guards: none of these may contribute to the main-day input total.
    for (const [suffix, status, date, branch] of [
      ['draft', 'DRAFT', '2026-12-01T12:00:00Z', branchId],
      ['void', 'VOIDED', '2026-12-01T12:00:00Z', branchId],
      ['before', 'POSTED', '2026-12-01T02:59:59Z', branchId],
      ['after', 'POSTED', '2026-12-02T03:00:00Z', branchId],
      ['branch', 'POSTED', '2026-12-01T12:00:00Z', otherBranchId],
    ] as const) {
      const ingredientId = branch === branchId ? flourId : `other-flour-${tag}`;
      if (branch !== branchId)
        await db.ingredient.create({
          data: {
            id: ingredientId,
            branchId: branch,
            name: 'Other flour',
            unit: 'KG',
          },
        });
      await db.productionEntry.create({
        data: {
          branchId: branch,
          entryNo: suffix,
          status,
          producedAt: new Date(date),
          createdById: 'fixture',
          lines: {
            create: {
              role: 'INPUT',
              ingredientId,
              enteredQuantity: 100,
              enteredUnit: 'KG',
              quantity: 100,
              expectedQuantity: 100,
            },
          },
        },
      });
    }
    await db.productionLine.create({
      data: {
        entryId: `${tag}-0`,
        role: 'OUTPUT',
        ingredientId: productId,
        enteredQuantity: 999,
        enteredUnit: 'KG',
        quantity: 999,
        expectedQuantity: 999,
      },
    });
  });

  afterAll(async () => {
    try {
      await db.productionEntry.deleteMany({
        where: { branchId: { in: [branchId, otherBranchId] } },
      });
      await db.restaurant.deleteMany({ where: { id: restaurantId } });
    } finally {
      await db.$disconnect();
    }
  });

  it('aggregates every posted input in the branch-local period, without a source-row cap', async () => {
    const result = await report.run('production-variance', branchId, from, to);
    expect(result.rows.find((r) => r[0] === 'Flour')).toEqual([
      'Flour',
      'KG',
      2001,
      2001,
      0,
      0,
      2001,
      0,
    ]);
    expect(result.rows).toHaveLength(3);
  });

  it('preserves incomplete coverage and exact stock decimals in the database result', async () => {
    const result = await report.run('production-variance', branchId, from, to);
    expect(result.rows.find((r) => r[0] === 'Milk')).toEqual([
      'Milk',
      'L',
      null,
      15,
      null,
      null,
      2,
      1,
    ]);
    expect(result.rows.find((r) => r[0] === 'Spice')).toEqual([
      'Spice',
      'KG',
      0.003,
      0.004,
      0.001,
      33.33,
      1,
      0,
    ]);
    expect(result.totals).toBeUndefined();
  });

  it('exports the same complete quantities and missing coverage to CSV and Excel', async () => {
    const result = await report.run('production-variance', branchId, from, to);
    const csv = (await renderReport(result, 'csv', 'Fixture day')).toString(
      'utf8',
    );
    expect(csv).toContain('Flour,KG,2001,2001,0,0,2001,0');
    expect(csv).toContain('Milk,L,,15,,,2,1');
    expect(csv).toContain('Spice,KG,0.003,0.004,0.001,33.33,1,0');
    expect(csv).not.toContain('Total,');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildXlsx(result, 'Fixture day')) as never);
    const sheet = workbook.worksheets[0];
    result.rows.forEach((row, index) =>
      row.forEach((value, column) => {
        expect(sheet.getCell(index + 5, column + 1).value).toBe(value ?? null);
      }),
    );
  });
});
