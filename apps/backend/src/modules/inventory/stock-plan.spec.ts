import { planStockUsage, type PlanCombo, type PlanItem } from './stock-plan';

const item = (over: Partial<PlanItem> & { id: string }): PlanItem => ({
  name: over.id,
  isCombo: false,
  tracking: 'NONE',
  stockIngredientId: null,
  stockQuantityPerSale: 1,
  recipe: [],
  ...over,
});
const map = (...items: PlanItem[]) => new Map(items.map((i) => [i.id, i]));

describe('planStockUsage', () => {
  it('deducts recipe ingredients for the sold quantity', () => {
    const items = map(
      item({
        id: 'pizza',
        tracking: 'RECIPE',
        recipe: [
          { ingredientId: 'flour', quantity: 0.25 },
          { ingredientId: 'cheese', quantity: 0.1 },
        ],
      }),
    );
    const plan = planStockUsage(
      [{ menuItemId: 'pizza', quantity: 3 }],
      items,
      [],
    );
    expect(plan.needs.get('flour')).toBe(0.75);
    expect(plan.needs.get('cheese')).toBe(0.3);
    expect(plan.skipped).toEqual([]);
  });

  it('choice combo with no picks deducts nothing (no fixed fallback)', () => {
    // The combo item itself is stock-tracked on purpose: counting it as a
    // leaf unit (fall-through) would deduct 'meal-stock' and fail below.
    const items = map(
      item({
        id: 'meal',
        isCombo: true,
        comboMaxSelect: 3,
        tracking: 'DIRECT',
        stockIngredientId: 'meal-stock',
        stockQuantityPerSale: 1,
      }),
      item({
        id: 'onion-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'dough',
        stockQuantityPerSale: 1,
      }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'meal', componentItemId: 'onion-pizza', quantity: 1 },
    ];
    // Buyer picked nothing (minSelect = 0): no snapshot rows, and the
    // configured components must not be deducted as if served.
    expect(
      planStockUsage([{ menuItemId: 'meal', quantity: 2 }], items, combos).needs
        .size,
    ).toBe(0);
    expect(
      planStockUsage(
        [{ menuItemId: 'meal', quantity: 2, comboSelections: [] }],
        items,
        combos,
      ).needs.size,
    ).toBe(0);
  });

  it('nested choice combo inside a fixed combo is not fixed-expanded', () => {
    const items = map(
      item({ id: 'bundle', isCombo: true, tracking: 'NONE' }),
      item({
        id: 'choice-child',
        isCombo: true,
        comboMaxSelect: 2,
        tracking: 'NONE',
      }),
      item({
        id: 'onion-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'dough',
        stockQuantityPerSale: 1,
      }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'bundle', componentItemId: 'choice-child', quantity: 1 },
      {
        comboItemId: 'choice-child',
        componentItemId: 'onion-pizza',
        quantity: 1,
      },
    ];
    // No nested picks exist (picks are top-level only), so the nested
    // choice combo's configured alternatives must not be deducted.
    expect(
      planStockUsage([{ menuItemId: 'bundle', quantity: 1 }], items, combos)
        .needs.size,
    ).toBe(0);
  });

  it('deducts a direct stock item without any recipe', () => {
    const items = map(
      item({
        id: 'cola',
        tracking: 'DIRECT',
        stockIngredientId: 'cola-bottle',
        stockQuantityPerSale: 1,
      }),
      item({
        id: 'wine-glass',
        tracking: 'DIRECT',
        stockIngredientId: 'wine-bottle',
        stockQuantityPerSale: 0.2,
      }),
    );
    const plan = planStockUsage(
      [
        { menuItemId: 'cola', quantity: 4 },
        { menuItemId: 'wine-glass', quantity: 5 },
      ],
      items,
      [],
    );
    expect(plan.needs.get('cola-bottle')).toBe(4);
    expect(plan.needs.get('wine-bottle')).toBe(1);
  });

  it('never moves stock for untracked items, even if a recipe row exists', () => {
    const items = map(
      item({
        id: 'water',
        tracking: 'NONE',
        recipe: [{ ingredientId: 'x', quantity: 1 }],
      }),
    );
    const plan = planStockUsage(
      [{ menuItemId: 'water', quantity: 9 }],
      items,
      [],
    );
    expect(plan.needs.size).toBe(0);
    expect(plan.skipped).toEqual([]);
  });

  it('expands combos into component recipes and direct items', () => {
    const items = map(
      item({ id: 'meal', isCombo: true }),
      item({
        id: 'burger',
        tracking: 'RECIPE',
        recipe: [{ ingredientId: 'bun', quantity: 1 }],
      }),
      item({
        id: 'cola',
        tracking: 'DIRECT',
        stockIngredientId: 'cola-bottle',
      }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'meal', componentItemId: 'burger', quantity: 1 },
      { comboItemId: 'meal', componentItemId: 'cola', quantity: 2 },
    ];
    const plan = planStockUsage(
      [{ menuItemId: 'meal', quantity: 3 }],
      items,
      combos,
    );
    expect(plan.needs.get('bun')).toBe(3);
    expect(plan.needs.get('cola-bottle')).toBe(6);
  });

  it('sums the same ingredient across lines, a combo and a standalone sale', () => {
    const items = map(
      item({ id: 'meal', isCombo: true }),
      item({
        id: 'cola',
        tracking: 'DIRECT',
        stockIngredientId: 'cola-bottle',
      }),
    );
    const plan = planStockUsage(
      [
        { menuItemId: 'meal', quantity: 1 },
        { menuItemId: 'cola', quantity: 2 },
      ],
      items,
      [{ comboItemId: 'meal', componentItemId: 'cola', quantity: 1 }],
    );
    expect(plan.needs.get('cola-bottle')).toBe(3);
  });

  it('reports tracked items with no mapping instead of skipping silently', () => {
    const items = map(
      item({ id: 'soup', name: 'Soup', tracking: 'RECIPE' }),
      item({ id: 'beer', name: 'Beer', tracking: 'DIRECT' }),
    );
    const plan = planStockUsage(
      [
        { menuItemId: 'soup', quantity: 1 },
        { menuItemId: 'beer', quantity: 1 },
        { menuItemId: 'ghost', quantity: 1 },
      ],
      items,
      [],
    );
    expect(plan.needs.size).toBe(0);
    expect(plan.skipped.map((s) => [s.name, s.reason])).toEqual([
      ['Soup', 'NO_RECIPE'],
      ['Beer', 'NO_STOCK_ITEM'],
      ['ghost', 'UNKNOWN_ITEM'],
    ]);
  });

  it('scales weighed DIRECT lines by recorded grams (quantities are per kg)', () => {
    const items = map(
      item({
        id: 'cheese',
        soldByWeight: true,
        tracking: 'DIRECT',
        stockIngredientId: 'cheese-wheel',
        stockQuantityPerSale: 1,
      }),
    );
    // 250 g of a per-kg-configured item deducts 0.25, not a full unit.
    expect(
      planStockUsage(
        [{ menuItemId: 'cheese', quantity: 1, weightGrams: 250 }],
        items,
        [],
      ).needs.get('cheese-wheel'),
    ).toBe(0.25);
    // 2 kg across two weighed lines deducts 2.
    expect(
      planStockUsage(
        [
          { menuItemId: 'cheese', quantity: 1, weightGrams: 1500 },
          { menuItemId: 'cheese', quantity: 1, weightGrams: 500 },
        ],
        items,
        [],
      ).needs.get('cheese-wheel'),
    ).toBe(2);
  });

  it('scales weighed RECIPE lines by recorded grams', () => {
    const items = map(
      item({
        id: 'biryani',
        soldByWeight: true,
        tracking: 'RECIPE',
        recipe: [{ ingredientId: 'rice', quantity: 0.8 }],
      }),
    );
    // 500 g at 0.8/kg of rice -> 0.4.
    expect(
      planStockUsage(
        [{ menuItemId: 'biryani', quantity: 1, weightGrams: 500 }],
        items,
        [],
      ).needs.get('rice'),
    ).toBe(0.4);
  });

  it('keeps per-unit behaviour when a weighed item has no recorded grams', () => {
    const items = map(
      item({
        id: 'cheese',
        soldByWeight: true,
        tracking: 'DIRECT',
        stockIngredientId: 'cheese-wheel',
        stockQuantityPerSale: 1,
      }),
    );
    expect(
      planStockUsage(
        [{ menuItemId: 'cheese', quantity: 2 }],
        items,
        [],
      ).needs.get('cheese-wheel'),
    ).toBe(2);
  });

  it('expands choice-combo selections instead of fixed recipe quantities', () => {
    const items = map(
      item({ id: 'meal', isCombo: true, tracking: 'NONE' }),
      item({
        id: 'onion-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'dough',
        stockQuantityPerSale: 1,
      }),
      item({
        id: 'corn-pizza',
        tracking: 'RECIPE',
        recipe: [{ ingredientId: 'corn', quantity: 0.2 }],
      }),
    );
    const combos: PlanCombo[] = [
      // Fixed recipe would deduct 1x onion + 1x corn per sale; the
      // buyer's picks (2x onion, 1x corn) must win instead.
      { comboItemId: 'meal', componentItemId: 'onion-pizza', quantity: 1 },
      { comboItemId: 'meal', componentItemId: 'corn-pizza', quantity: 1 },
    ];
    const plan = planStockUsage(
      [
        {
          menuItemId: 'meal',
          quantity: 1,
          comboSelections: [
            { componentItemId: 'onion-pizza', quantity: 2 },
            { componentItemId: 'corn-pizza', quantity: 1 },
          ],
        },
      ],
      items,
      combos,
    );
    expect(plan.needs.get('dough')).toBe(2);
    expect(plan.needs.get('corn')).toBe(0.2);
  });

  it('expands frozen picks even when the combo was since retired', () => {
    const items = map(
      // Sold as a choice combo, later converted back to a plain item.
      item({ id: 'meal', isCombo: false, tracking: 'NONE' }),
      item({
        id: 'onion-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'dough',
        stockQuantityPerSale: 1,
      }),
    );
    const plan = planStockUsage(
      [
        {
          menuItemId: 'meal',
          quantity: 2,
          comboSelections: [{ componentItemId: 'onion-pizza', quantity: 3 }],
        },
      ],
      items,
      [],
    );
    expect(plan.needs.get('dough')).toBe(6);
  });

  it('expands a combo nested inside a fixed combo', () => {
    const items = map(
      item({ id: 'meal', isCombo: true }),
      item({ id: 'duo', isCombo: true }),
      item({
        id: 'onion-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'dough',
        stockQuantityPerSale: 1,
      }),
      item({
        id: 'corn-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'corn-stock',
        stockQuantityPerSale: 2,
      }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'meal', componentItemId: 'duo', quantity: 1 },
      { comboItemId: 'duo', componentItemId: 'onion-pizza', quantity: 2 },
      { comboItemId: 'duo', componentItemId: 'corn-pizza', quantity: 1 },
    ];
    const plan = planStockUsage(
      [{ menuItemId: 'meal', quantity: 2 }],
      items,
      combos,
    );
    // 2 meals -> 2 duos -> 4 onion (x1 dough) and 2 corn (x2 corn-stock).
    expect(plan.needs.get('dough')).toBe(4);
    expect(plan.needs.get('corn-stock')).toBe(4);
  });

  it('expands a nested combo picked on a choice combo', () => {
    const items = map(
      item({ id: 'meal', isCombo: true }),
      item({ id: 'duo', isCombo: true }),
      item({
        id: 'onion-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'dough',
        stockQuantityPerSale: 1,
      }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'duo', componentItemId: 'onion-pizza', quantity: 2 },
    ];
    const plan = planStockUsage(
      [
        {
          menuItemId: 'meal',
          quantity: 1,
          comboSelections: [{ componentItemId: 'duo', quantity: 2 }],
        },
      ],
      items,
      combos,
    );
    // 2 duos picked -> 4 onion pizzas -> 4 dough.
    expect(plan.needs.get('dough')).toBe(4);
  });

  it('terminates on a component cycle instead of recursing forever', () => {
    const items = map(
      item({ id: 'a', isCombo: true }),
      item({ id: 'b', isCombo: true }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'a', componentItemId: 'b', quantity: 1 },
      { comboItemId: 'b', componentItemId: 'a', quantity: 1 },
    ];
    const plan = planStockUsage(
      [{ menuItemId: 'a', quantity: 1 }],
      items,
      combos,
    );
    // Both are untracked leaves once the cycle guard stops the expansion.
    expect(plan.needs.size).toBe(0);
  });

  it('uses the frozen leaf expansion instead of current combo definitions', () => {
    const items = map(
      item({ id: 'meal', isCombo: true, tracking: 'NONE' }),
      // 'duo' is a fixed combo whose CURRENT definition points at corn;
      // at sale time it pointed at onion (frozen below).
      item({ id: 'duo', isCombo: true, tracking: 'NONE' }),
      item({
        id: 'onion-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'dough',
        stockQuantityPerSale: 1,
      }),
      item({
        id: 'corn-pizza',
        tracking: 'DIRECT',
        stockIngredientId: 'corn-stock',
        stockQuantityPerSale: 1,
      }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'duo', componentItemId: 'corn-pizza', quantity: 3 },
    ];
    const plan = planStockUsage(
      [
        {
          menuItemId: 'meal',
          quantity: 2,
          comboSelections: [
            {
              componentItemId: 'duo',
              quantity: 1,
              // Frozen at sale: 1 duo = 2 onion pizzas.
              expandedComponents: [{ menuItemId: 'onion-pizza', quantity: 2 }],
            },
          ],
        },
      ],
      items,
      combos,
    );
    // 2 meals × 1 duo × 2 onion = 4 dough; current definition (corn×3)
    // must not leak into the restore/deduct plan.
    expect(plan.needs.get('dough')).toBe(4);
    expect(plan.needs.has('corn-stock')).toBe(false);
  });

  it('frozen identity expansion keeps a picked leaf a leaf even if it later became a combo', () => {
    const items = map(
      item({ id: 'meal', isCombo: true, tracking: 'NONE' }),
      item({
        id: 'side',
        isCombo: true,
        tracking: 'DIRECT',
        stockIngredientId: 'side-stock',
        stockQuantityPerSale: 2,
      }),
      item({
        id: 'soup',
        tracking: 'DIRECT',
        stockIngredientId: 'soup-stock',
        stockQuantityPerSale: 1,
      }),
    );
    const combos: PlanCombo[] = [
      { comboItemId: 'side', componentItemId: 'soup', quantity: 5 },
    ];
    const plan = planStockUsage(
      [
        {
          menuItemId: 'meal',
          quantity: 1,
          comboSelections: [
            {
              componentItemId: 'side',
              quantity: 1,
              expandedComponents: [{ menuItemId: 'side', quantity: 1 }],
            },
          ],
        },
      ],
      items,
      combos,
    );
    expect(plan.needs.get('side-stock')).toBe(2);
    expect(plan.needs.has('soup-stock')).toBe(false);
  });

  it('ignores zero or negative quantities', () => {
    const items = map(
      item({
        id: 'cola',
        tracking: 'DIRECT',
        stockIngredientId: 'cola-bottle',
      }),
    );
    expect(
      planStockUsage([{ menuItemId: 'cola', quantity: 0 }], items, []).needs
        .size,
    ).toBe(0);
  });
});
