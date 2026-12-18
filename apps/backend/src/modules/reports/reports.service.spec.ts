import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  assertCanViewReport,
  canViewReport,
  ReportsService,
} from './reports.service';

// PostgreSQL aggregation/filtering is exercised in reports-production-variance.e2e-spec.ts.
// These fixtures represent its Decimal sums and non-null counts, not a second aggregation algorithm.
const group = (
  id: string,
  expected: string | null,
  actual: string,
  vouchers = 1,
  recorded = vouchers,
) => ({
  ingredientId: id,
  _sum: {
    expectedQuantity: expected === null ? null : new Prisma.Decimal(expected),
    quantity: new Prisma.Decimal(actual),
  },
  _count: { _all: vouchers, expectedQuantity: recorded },
});
const ingredients = [
  { id: 'tomato', name: 'Tomato', unit: 'KG' },
  { id: 'milk', name: 'Milk', unit: 'L' },
];
function make(groups: ReturnType<typeof group>[]) {
  const prisma = {
    productionLine: { groupBy: jest.fn().mockResolvedValue(groups) },
    ingredient: { findMany: jest.fn().mockResolvedValue(ingredients) },
  };
  const svc = new ReportsService(
    prisma as never,
    { tzForBranch: () => Promise.resolve('Asia/Kolkata') } as never,
    {} as never,
  );
  const run = () =>
    svc.run('production-variance', 'b1', '2026-12-01', '2026-12-02');
  return { svc, run };
}

describe('ReportsService production-variance', () => {
  it('computes complete variance and sorts known differences by magnitude', async () => {
    const { run } = make([
      group('milk', '5', '4.5'),
      group('tomato', '18', '20', 2),
    ]);
    expect((await run()).rows).toEqual([
      ['Tomato', 'KG', 18, 20, 2, 11.11, 2, 0],
      ['Milk', 'L', 5, 4.5, -0.5, -10, 1, 0],
    ]);
  });

  it('keeps an unrecorded expectation unknown instead of reporting excess usage', async () => {
    const { run } = make([group('tomato', null, '5', 1, 0)]);
    expect((await run()).rows[0]).toEqual([
      'Tomato',
      'KG',
      null,
      5,
      null,
      null,
      1,
      1,
    ]);
  });

  it('does not compare a partial expected total against all actual consumption', async () => {
    const { run } = make([group('tomato', '10', '15', 2, 1)]);
    expect((await run()).rows[0]).toEqual([
      'Tomato',
      'KG',
      null,
      15,
      null,
      null,
      2,
      1,
    ]);
  });

  it('keeps a recorded zero distinct from unknown, with no defined percentage', async () => {
    const { run } = make([group('tomato', '0', '5')]);
    expect((await run()).rows[0]).toEqual([
      'Tomato',
      'KG',
      0,
      5,
      5,
      null,
      1,
      0,
    ]);
  });

  it('preserves three decimal places for quantities instead of rounding stock to money precision', async () => {
    const { run } = make([group('tomato', '0.003', '0.004')]);
    expect((await run()).rows[0]).toEqual([
      'Tomato',
      'KG',
      0.003,
      0.004,
      0.001,
      33.33,
      1,
      0,
    ]);
  });

  it('keeps an unknown variance separate from zero and after comparable rows', async () => {
    const { run } = make([
      group('milk', null, '50', 1, 0),
      group('tomato', '5', '5'),
    ]);
    const { rows } = await run();
    expect(rows.map((r) => [r[0], r[4]])).toEqual([
      ['Tomato', 0],
      ['Milk', null],
    ]);
  });

  it('does not publish a grand total across unlike stock units', async () => {
    const { run } = make([group('tomato', '2', '2'), group('milk', '3', '3')]);
    expect((await run()).totals).toBeUndefined();
  });

  it('returns an empty report without an invented zero total', async () => {
    const { run } = make([]);
    expect(await run()).toMatchObject({ rows: [] });
    expect((await run()).totals).toBeUndefined();
  });

  it('requires manufacturing report access without adding a sales permission requirement', () => {
    expect(canViewReport(['reports.access'], 'production-variance')).toBe(
      false,
    );
    expect(() =>
      assertCanViewReport(['reports.access'], 'production-variance'),
    ).toThrow(ForbiddenException);
    expect(
      canViewReport(
        ['reports.access', 'production.report'],
        'production-variance',
      ),
    ).toBe(true);
    expect(
      canViewReport(
        ['reports.access', 'inventory.manage'],
        'production-variance',
      ),
    ).toBe(true);
    const { svc } = make([]);
    expect(
      svc
        .catalog(['reports.access'])
        .some((r) => r.key === 'production-variance'),
    ).toBe(false);
    expect(
      svc
        .catalog(['reports.access', 'production.report'])
        .some((r) => r.key === 'production-variance'),
    ).toBe(true);
  });

  it('table-turnover sums revenue per table alongside orders and avg minutes', async () => {
    const t0 = new Date('2026-12-01T10:00:00Z');
    const row = (
      mins: number,
      total: string,
      number: string,
      name: string | null,
      tip = '0',
    ) => ({
      createdAt: t0,
      billedAt: new Date(t0.getTime() + mins * 60_000),
      totalAmount: new Prisma.Decimal(total),
      tipAmount: new Prisma.Decimal(tip),
      table: { number, name },
    });
    const prisma = {
      order: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            row(30, '500', '3', 'Table 3', '50'),
            row(60, '300', '3', 'Table 3'),
            row(45, '200', '4', null),
          ]),
      },
    };
    const svc = new ReportsService(
      prisma as never,
      { tzForBranch: () => Promise.resolve('Asia/Kolkata') } as never,
      {} as never,
    );
    const r = await svc.run('table-turnover', 'b1', '2026-12-01', '2026-12-02');
    expect(r.columns).toEqual([
      'Table',
      'Orders',
      'Revenue',
      'Avg minutes per order',
    ]);
    expect(r.rows).toEqual([
      ['Table 3', 2, 750, 45],
      ['Table 4', 1, 200, 45],
    ]);
  });

  it('gates table-turnover revenue behind the sales view permission', () => {
    expect(canViewReport(['reports.access'], 'table-turnover')).toBe(false);
    expect(
      canViewReport(
        ['reports.access', 'dashboard.sales.view'],
        'table-turnover',
      ),
    ).toBe(true);
    const { svc } = make([]);
    expect(
      svc.catalog(['reports.access']).some((r) => r.key === 'table-turnover'),
    ).toBe(false);
    expect(
      svc
        .catalog(['reports.access', 'dashboard.sales.view'])
        .some((r) => r.key === 'table-turnover'),
    ).toBe(true);
  });

  it('rejects invalid dates and reversed ranges', async () => {
    const { svc } = make([]);
    await expect(
      svc.run('production-variance', 'b1', 'not-a-date', '2026-12-02'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.run('production-variance', 'b1', '2026-12-02', '2026-12-01'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

/* eslint-disable @typescript-eslint/no-unsafe-assignment -- hand-built Prisma/jest mocks */
function makeSalesReports(o: {
  orderItems?: unknown[];
  usage?: { ingredientId: string; _sum: { quantity: number } }[];
  ingredients?: unknown[];
  recipes?: unknown[];
}) {
  const prisma = {
    orderItem: { findMany: jest.fn().mockResolvedValue(o.orderItems ?? []) },
    stockMovement: { groupBy: jest.fn().mockResolvedValue(o.usage ?? []) },
    ingredient: { findMany: jest.fn().mockResolvedValue(o.ingredients ?? []) },
    productRecipe: { findMany: jest.fn().mockResolvedValue(o.recipes ?? []) },
  };
  const time = { tzForBranch: jest.fn().mockResolvedValue('Asia/Kolkata') };
  const svc = new ReportsService(prisma as never, time as never, {} as never);
  return { svc, prisma };
}

describe('ReportsService sales-variance', () => {
  const orderItem = {
    id: 'oi-1',
    quantity: 2,
    portionRatio: 1,
    recipeVersion: 1,
    menuItem: { stockIngredientId: 'stock-1' },
  };
  // 10 KG of sauce takes 0.5 KG tomato + 0.2 KG onion per `baseOutputQty`.
  const recipe = {
    id: 'rp-1',
    branchId: 'b1',
    outputIngredientId: 'stock-1',
    version: 1,
    isActive: true,
    name: 'Tomato Sauce',
    baseOutputQty: 0.5,
    lines: [
      { ingredientId: 'ing-tomato', quantity: 0.5 },
      { ingredientId: 'ing-onion', quantity: 0.2 },
    ],
  } as any;
  const ingredients = [
    { id: 'ing-tomato', name: 'Tomato', unit: 'KG' },
    { id: 'ing-onion', name: 'Onion', unit: 'KG' },
  ];
  const run = (svc: ReportsService) =>
    svc.run('sales-variance', 'b1', '2026-12-01', '2026-12-02');

  it('computes theoretical vs actual variance per ingredient', async () => {
    const { svc } = makeSalesReports({
      orderItems: [orderItem],
      usage: [
        { ingredientId: 'ing-tomato', _sum: { quantity: -3 } },
        { ingredientId: 'ing-onion', _sum: { quantity: -0.6 } },
      ],
      recipes: [recipe],
      ingredients,
    });
    const rows = (await run(svc)).rows as unknown[][];
    // 2 sold x 0.5 / baseOutputQty 0.5 = 2 KG tomato expected, 3 used.
    expect(rows.find((r) => r[0] === 'Tomato')).toEqual([
      'Tomato',
      'KG',
      2,
      3,
      1,
      50,
      1,
    ]);
    expect(rows.find((r) => r[0] === 'Onion')).toEqual([
      'Onion',
      'KG',
      0.8,
      0.6,
      -0.2,
      -25,
      1,
    ]);
  });

  it('only counts production use, aggregated in the database', async () => {
    const { svc, prisma } = makeSalesReports({ ingredients });
    await run(svc);
    expect(prisma.stockMovement.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ type: 'PRODUCTION_USE' }),
      }),
    );
  });

  it('skips lines sold under a different recipe version', async () => {
    const { svc } = makeSalesReports({
      orderItems: [{ ...orderItem, recipeVersion: 2 }],
      recipes: [recipe],
      ingredients,
    });
    expect(((await run(svc)).rows as unknown[][]).length).toBe(0);
  });

  it('has no cross-unit grand total row', async () => {
    const { svc } = makeSalesReports({
      orderItems: [orderItem],
      recipes: [recipe],
      ingredients,
    });
    expect((await run(svc)).totals).toBeUndefined();
  });

  it('rejects invalid dates', async () => {
    const { svc } = makeSalesReports({});
    await expect(
      svc.run('sales-variance', 'b1', 'not-a-date', '2026-12-02'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.run('sales-variance', 'b1', '2026-12-02', '2026-12-01'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

function makeCountsReports(o: {
  takes?: unknown[];
  movements?: unknown[];
  takeAdjustments?: unknown[];
  orderItems?: unknown[];
  totalSalesLines?: number;
  recipes?: unknown[];
  ingredients?: unknown[];
}) {
  const prisma = {
    stockTake: { findMany: jest.fn().mockResolvedValue(o.takes ?? []) },
    stockMovement: {
      groupBy: jest
        .fn()
        // First call: all movements; second: stock-take corrections only.
        .mockResolvedValueOnce(o.movements ?? [])
        .mockResolvedValue(o.takeAdjustments ?? []),
    },
    orderItem: {
      findMany: jest.fn().mockResolvedValue(o.orderItems ?? []),
      count: jest.fn().mockResolvedValue(o.totalSalesLines ?? 0),
    },
    ingredient: { findMany: jest.fn().mockResolvedValue(o.ingredients ?? []) },
    productRecipe: { findMany: jest.fn().mockResolvedValue(o.recipes ?? []) },
  };
  const time = { tzForBranch: jest.fn().mockResolvedValue('Asia/Kolkata') };
  const svc = new ReportsService(prisma as never, time as never, {} as never);
  return { svc, prisma };
}

describe('ReportsService counts-variance', () => {
  const openingTake = {
    // Before the IST-midnight range start (2026-11-30T18:30Z) for 2026-12-01.
    takenAt: new Date('2026-11-30T00:00:00Z'),
    lines: [
      {
        ingredientId: 'ing-tomato',
        name: 'Tomato',
        unit: 'KG',
        expected: '8',
        counted: '10',
        difference: '2',
      },
      {
        ingredientId: 'ing-onion',
        name: 'Onion',
        unit: 'KG',
        expected: '3',
        counted: '3',
        difference: '0',
      },
    ],
  };
  const closingTake = {
    takenAt: new Date('2026-12-08T00:00:00Z'),
    lines: [
      {
        ingredientId: 'ing-tomato',
        name: 'Tomato',
        unit: 'KG',
        expected: '12',
        counted: '11',
        difference: '-1',
      },
      {
        ingredientId: 'ing-onion',
        name: 'Onion',
        unit: 'KG',
        expected: '2',
        counted: '1.5',
        difference: '-0.5',
      },
    ],
  };
  const ingredients = [
    { id: 'ing-tomato', name: 'Tomato', unit: 'KG' },
    { id: 'ing-onion', name: 'Onion', unit: 'KG' },
  ];
  const recipe = {
    id: 'rp-1',
    branchId: 'b1',
    outputIngredientId: 'stock-1',
    version: 1,
    isActive: true,
    baseOutputQty: 0.5,
    lines: [
      { ingredientId: 'ing-tomato', quantity: 0.5 },
      { ingredientId: 'ing-onion', quantity: 0.2 },
    ],
  } as any;
  const orderItem = {
    quantity: 2,
    portionRatio: 1,
    recipeVersion: 1,
    menuItem: { stockIngredientId: 'stock-1' },
  };
  const run = (svc: ReportsService) =>
    svc.run('counts-variance', 'b1', '2026-12-01', '2026-12-31');

  it('reconciles actual physical usage against sales theory between counts', async () => {
    const { svc } = makeCountsReports({
      takes: [openingTake, closingTake],
      movements: [
        { ingredientId: 'ing-tomato', type: 'RECEIPT', _sum: { quantity: 20 } },
        {
          ingredientId: 'ing-tomato',
          type: 'PURCHASE_RETURN',
          _sum: { quantity: -2 },
        },
        {
          ingredientId: 'ing-tomato',
          type: 'CONSUMPTION',
          _sum: { quantity: -16 },
        },
        { ingredientId: 'ing-tomato', type: 'WASTE', _sum: { quantity: -1 } },
        {
          ingredientId: 'ing-tomato',
          type: 'ADJUSTMENT',
          _sum: { quantity: -1 },
        },
        { ingredientId: 'ing-onion', type: 'RECEIPT', _sum: { quantity: 5 } },
        {
          ingredientId: 'ing-onion',
          type: 'PRODUCTION_USE',
          _sum: { quantity: -0.5 },
        },
      ],
      takeAdjustments: [{ ingredientId: 'ing-tomato', _sum: { quantity: -1 } }],
      orderItems: [orderItem],
      totalSalesLines: 3,
      recipes: [recipe],
      ingredients,
    });
    const result = await run(svc);
    const rows = result.rows as unknown[][];
    // Tomato: opening 10 + received 20 (take adjustment -1 excluded) - sent back 2 - closing 11 = 17 actual.
    // Theory: 2 sold x 0.5 / 0.5 base = 2. Variance 15.
    expect(rows.find((r) => r[0] === 'Tomato')).toEqual([
      'Tomato',
      'KG',
      10,
      20,
      2,
      11,
      17,
      2,
      16,
      1,
      -1,
      15,
      750,
    ]);
    // Onion: 3 + 5 - 1.5 = 6.5 actual; theory 0.8; book usage 0.5.
    expect(rows.find((r) => r[0] === 'Onion')).toEqual([
      'Onion',
      'KG',
      3,
      5,
      0,
      1.5,
      6.5,
      0.8,
      0.5,
      0,
      0,
      5.7,
      712.5,
    ]);
    // 3 sold lines, 1 had a usable recipe.
    expect(result.totals).toEqual([
      'Sales lines between counts',
      3,
      'without usable recipe',
      2,
    ]);
  });

  it('keeps actual usage unknown when an ingredient was not counted at both ends', async () => {
    const { svc } = makeCountsReports({
      takes: [
        openingTake,
        {
          takenAt: closingTake.takenAt,
          lines: [{ ingredientId: 'ing-onion', counted: '1.5' }],
        },
      ],
      ingredients,
    });
    const rows = (await run(svc)).rows as unknown[][];
    const tomato = rows.find((r) => r[0] === 'Tomato')!;
    expect(tomato[5]).toBeNull();
    expect(tomato[6]).toBeNull();
    expect(tomato[11]).toBeNull();
    expect(tomato[12]).toBeNull();
  });

  it('rejects a period with no opening or closing count', async () => {
    const noOpening = makeCountsReports({
      takes: [closingTake],
    });
    await expect(run(noOpening.svc)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const noClosing = makeCountsReports({
      takes: [openingTake],
    });
    await expect(run(noClosing.svc)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('is gated by the sales view like other sales-derived reports', () => {
    expect(canViewReport(['reports.access'], 'counts-variance')).toBe(false);
    expect(
      canViewReport(
        ['reports.access', 'dashboard.sales.view'],
        'counts-variance',
      ),
    ).toBe(true);
  });
});
