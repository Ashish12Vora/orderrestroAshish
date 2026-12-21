/* eslint-disable @typescript-eslint/no-unsafe-return -- hand-built Prisma/jest mocks */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- hand-built Prisma rows */
import { OrdersService, planKotGroups } from './orders.service';

const svc = () =>
  new OrdersService(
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

const menuItem = {
  id: 'm1',
  name: 'Pizza',
  price: 100,
  halfPrice: null,
  taxRatePercent: 10,
} as never;
const modifier = {
  id: 'x1',
  name: 'Extra cheese',
  priceAdjustment: 20,
} as never;

const lineFor = (taxMode: 'INCLUSIVE' | 'EXCLUSIVE') =>
  (svc() as any).buildLine(
    { menuItemId: 'm1', quantity: 1, modifierIds: ['x1'] },
    new Map([['m1', menuItem]]),
    new Map([['x1', modifier]]),
    taxMode,
    false,
  );

describe('unitPriceSnapshot', () => {
  it('reconciles qty x rate to the line total in INCLUSIVE mode', () => {
    const line = lineFor('INCLUSIVE');
    expect(line.priced.lineTotal).toBe(120);
    expect(line.menuItem.price).toBe(120); // was 100
    expect(line.menuItem.price * 1).toBe(line.priced.lineTotal);
  });

  it('reconciles qty x rate to the line total in EXCLUSIVE mode', () => {
    const line = lineFor('EXCLUSIVE');
    expect(line.priced.lineTotal).toBe(132);
    expect(line.menuItem.price).toBe(132); // was 112
    expect(line.menuItem.price * 1).toBe(line.priced.lineTotal);
  });
});

describe('weighed lines', () => {
  const weightedItem = {
    id: 'w1',
    name: 'Mysore Pak',
    price: 0,
    halfPrice: null,
    taxRatePercent: 0,
    soldByWeight: true,
    weightPricePerKg: 800,
  } as never;
  const build = (cart: Record<string, unknown>) =>
    (svc() as any).buildLine(
      { menuItemId: 'w1', quantity: 1, modifierIds: [], ...cart },
      new Map([['w1', weightedItem]]),
      new Map(),
      'INCLUSIVE',
      false,
    );

  it('prices by weighed grams and snapshots weight + per-kg price', () => {
    const line = build({ weightGrams: 250 });
    expect(line.priced.lineTotal).toBe(200);
    expect(line.menuItem.price).toBe(200);
    expect(line.menuItem.name).toBe('Mysore Pak (250 g)');
    expect(line.weighted).toEqual({
      weightGrams: 250,
      weightPricePerKg: 800,
      grossWeightGrams: null,
      tareWeightGrams: null,
    });
  });

  it('rounds the weighed charge to 2 decimals', () => {
    const item = {
      ...(weightedItem as unknown as Record<string, unknown>),
      weightPricePerKg: 333,
    } as never;
    const line = (svc() as any).buildLine(
      { menuItemId: 'w1', quantity: 1, modifierIds: [], weightGrams: 150 },
      new Map([['w1', item]]),
      new Map(),
      'INCLUSIVE',
      false,
    );
    expect(line.priced.lineTotal).toBe(49.95);
  });

  it('rejects missing weight, quantity != 1, portions, and weight on plain items', () => {
    expect(() => build({})).toThrow(/needs a weight/);
    expect(() => build({ weightGrams: 100, quantity: 2 })).toThrow(
      /one weighed line/,
    );
    expect(() => build({ weightGrams: 100, portion: 'HALF' })).toThrow(
      /no portions/,
    );
    expect(() =>
      (svc() as any).buildLine(
        { menuItemId: 'm1', quantity: 1, modifierIds: [], weightGrams: 100 },
        new Map([['m1', menuItem]]),
        new Map(),
        'INCLUSIVE',
        false,
      ),
    ).toThrow(/not sold by weight/);
  });

  it('derives net from gross minus tare and snapshots all three', () => {
    const line = build({ grossWeightGrams: 1200, tareWeightGrams: 200 });
    expect(line.weighted).toEqual({
      weightGrams: 1000,
      weightPricePerKg: 800,
      grossWeightGrams: 1200,
      tareWeightGrams: 200,
    });
    expect(line.priced.lineTotal).toBe(800);
    // A consistent explicit net is accepted.
    expect(
      build({ grossWeightGrams: 1200, tareWeightGrams: 200, weightGrams: 1000 })
        .weighted.weightGrams,
    ).toBe(1000);
  });

  it('rejects inconsistent gross/tare/net combinations', () => {
    expect(() =>
      build({ grossWeightGrams: 1200, tareWeightGrams: 200, weightGrams: 999 }),
    ).toThrow(/gross minus tare/);
    expect(() =>
      build({ grossWeightGrams: 200, tareWeightGrams: 200 }),
    ).toThrow(/tare must be less/);
    expect(() => build({ tareWeightGrams: 50 })).toThrow(/tare needs a gross/);
    expect(() =>
      (svc() as any).buildLine(
        {
          menuItemId: 'm1',
          quantity: 1,
          modifierIds: [],
          grossWeightGrams: 500,
        },
        new Map([['m1', menuItem]]),
        new Map(),
        'INCLUSIVE',
        false,
      ),
    ).toThrow(/not sold by weight/);
  });
});

describe('course assignment in buildLine', () => {
  const courses = new Map([
    ['c1', { id: 'c1', name: 'Starters', sortOrder: 0, isActive: true }],
    ['c2', { id: 'c2', name: 'Mains', sortOrder: 1, isActive: true }],
    ['c3', { id: 'c3', name: 'Desserts', sortOrder: 2, isActive: false }],
  ]);
  const build = (cart: Record<string, unknown>, item = menuItem) =>
    (svc() as any).buildLine(
      { menuItemId: 'm1', quantity: 1, modifierIds: [], ...cart },
      new Map([['m1', item]]),
      new Map(),
      'INCLUSIVE',
      false,
      new Map(),
      courses,
    );

  it('uses an explicit active course from the cart', () => {
    expect(build({ courseId: 'c2' }).course).toEqual({
      id: 'c2',
      name: 'Mains',
    });
  });

  it('rejects an unknown or inactive explicit course', () => {
    expect(() => build({ courseId: 'nope' })).toThrow(/Course is invalid/);
    expect(() => build({ courseId: 'c3' })).toThrow(/Course is invalid/);
  });

  it('falls back to the menu item default course, softly when inactive', () => {
    const withDefault = {
      ...(menuItem as unknown as Record<string, unknown>),
      defaultCourseId: 'c1',
    } as never;
    expect(build({}, withDefault).course).toEqual({
      id: 'c1',
      name: 'Starters',
    });
    const staleDefault = {
      ...(menuItem as unknown as Record<string, unknown>),
      defaultCourseId: 'c3',
    } as never;
    expect(build({}, staleDefault).course).toBeNull();
  });

  it('leaves lines course-less by default (original behaviour)', () => {
    expect(build({}).course).toBeNull();
  });
});

describe('planKotGroups', () => {
  const courses = [
    { id: 'c1', name: 'Starters', sortOrder: 0 },
    { id: 'c2', name: 'Mains', sortOrder: 1 },
    { id: 'c3', name: 'Desserts', sortOrder: 2 },
  ];
  const stations = new Map([
    ['m1', 's1'],
    ['m2', 's1'],
    ['m3', 's2'],
  ]);

  it('groups by station + course and holds later courses only', () => {
    const groups = planKotGroups(
      [
        {
          id: 'i1',
          menuItemId: 'm1',
          courseId: 'c1',
          courseNameSnapshot: 'Starters',
        },
        {
          id: 'i2',
          menuItemId: 'm2',
          courseId: 'c2',
          courseNameSnapshot: 'Mains',
        },
        {
          id: 'i3',
          menuItemId: 'm3',
          courseId: 'c2',
          courseNameSnapshot: 'Mains',
        },
        {
          id: 'i4',
          menuItemId: 'm1',
          courseId: null,
          courseNameSnapshot: null,
        },
      ],
      stations,
      courses,
    );
    expect(groups).toHaveLength(4);
    const byCourse = (id: string | null) =>
      groups.find((g) => g.courseId === id && g.stationId === 's1');
    expect(byCourse('c1')?.held).toBe(false);
    expect(byCourse('c2')?.held).toBe(true);
    expect(byCourse(null)?.held).toBe(false);
    expect(groups.find((g) => g.stationId === 's2')?.held).toBe(true);
    expect(byCourse('c2')?.items.map((i) => i.id)).toEqual(['i2']);
  });

  it('falls back to the course list name when the snapshot is missing', () => {
    const groups = planKotGroups(
      [
        {
          id: 'i1',
          menuItemId: 'm1',
          courseId: 'c3',
          courseNameSnapshot: null,
        },
      ],
      stations,
      courses,
    );
    expect(groups[0].courseNameSnapshot).toBe('Desserts');
    // The only course present fires immediately, held or not.
    expect(groups[0].held).toBe(false);
  });
});

describe('per-diner seat/allergy passthrough', () => {
  const build = (cart: Record<string, unknown>) =>
    (svc() as any).buildLine(
      { menuItemId: 'm1', quantity: 1, modifierIds: [], ...cart },
      new Map([['m1', menuItem]]),
      new Map(),
      'INCLUSIVE',
      false,
    );

  it('carries seat + allergy note through, trimming whitespace-only notes to null', () => {
    expect(
      build({ seatNumber: 2, allergyNote: '  nut allergy  ' }).seat,
    ).toEqual({
      seatNumber: 2,
      allergyNote: 'nut allergy',
    });
    expect(build({ seatNumber: 3 }).seat).toEqual({
      seatNumber: 3,
      allergyNote: null,
    });
    expect(build({ allergyNote: '   ' }).seat).toEqual({
      seatNumber: null,
      allergyNote: null,
    });
    expect(build({}).seat).toEqual({ seatNumber: null, allergyNote: null });
  });
});

describe('choice-combo picks in buildLine', () => {
  const comboItem = {
    ...(menuItem as unknown as Record<string, unknown>),
    id: 'combo1',
    name: 'Fun Meal',
    price: 460,
    taxRatePercent: 0,
    isCombo: true,
    comboMinSelect: 4,
    comboMaxSelect: 4,
    soldByWeight: false,
  } as never;
  const components = new Map([
    [
      'combo1',
      [
        { componentItemId: 'onion', name: 'Onion Pizza' },
        { componentItemId: 'corn', name: 'Golden Corn Pizza' },
      ],
    ],
  ]);
  const build = (cart: Record<string, unknown>) =>
    (svc() as any).buildLine(
      { menuItemId: 'combo1', quantity: 1, modifierIds: [], ...cart },
      new Map([['combo1', comboItem]]),
      new Map(),
      'INCLUSIVE',
      false,
      new Map(),
      new Map(),
      components,
    );

  it('aggregates repeated picks of the same component', () => {
    const line = build({
      comboSelections: [
        { componentItemId: 'onion', quantity: 2 },
        { componentItemId: 'onion', quantity: 1 },
        { componentItemId: 'corn', quantity: 1 },
      ],
    });
    expect(line.comboSelections).toEqual([
      { componentItemId: 'onion', quantity: 3, nameSnapshot: 'Onion Pizza' },
      {
        componentItemId: 'corn',
        quantity: 1,
        nameSnapshot: 'Golden Corn Pizza',
      },
    ]);
    expect(line.priced.lineTotal).toBe(460);
  });

  it('rejects totals outside the min/max and unknown components', () => {
    expect(() =>
      build({ comboSelections: [{ componentItemId: 'onion', quantity: 3 }] }),
    ).toThrow(/Choose between 4 and 4/);
    expect(() =>
      build({ comboSelections: [{ componentItemId: 'onion', quantity: 5 }] }),
    ).toThrow(/Choose between 4 and 4/);
    expect(() =>
      build({
        comboSelections: [
          { componentItemId: 'onion', quantity: 3 },
          { componentItemId: 'nope', quantity: 1 },
        ],
      }),
    ).toThrow(/not part of this combo/);
    expect(() => build({})).toThrow(/Choose between 4 and 4/);
  });

  it('rejects picks of a component that is not available right now', () => {
    const paused = new Map([
      [
        'combo1',
        [
          { componentItemId: 'onion', name: 'Onion Pizza', available: false },
          {
            componentItemId: 'corn',
            name: 'Golden Corn Pizza',
            available: true,
          },
        ],
      ],
    ]);
    expect(() =>
      (svc() as any).buildLine(
        {
          menuItemId: 'combo1',
          quantity: 1,
          modifierIds: [],
          comboSelections: [
            { componentItemId: 'onion', quantity: 2 },
            { componentItemId: 'corn', quantity: 2 },
          ],
        },
        new Map([['combo1', comboItem]]),
        new Map(),
        'INCLUSIVE',
        false,
        new Map(),
        new Map(),
        paused,
      ),
    ).toThrow(/Onion Pizza is not available right now/);
  });

  it('rejects picks on a non-choice item', () => {
    expect(() =>
      (svc() as any).buildLine(
        {
          menuItemId: 'm1',
          quantity: 1,
          modifierIds: [],
          comboSelections: [{ componentItemId: 'onion', quantity: 1 }],
        },
        new Map([['m1', menuItem]]),
        new Map(),
        'INCLUSIVE',
        false,
      ),
    ).toThrow(/does not take combo picks/);
  });
});
