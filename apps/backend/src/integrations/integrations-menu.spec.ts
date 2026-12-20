/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- hand-built prisma fakes, jest mocks are untyped by design */
import { IntegrationsService } from './integrations.service';

function build(categories: unknown[] = []) {
  const prisma = {
    branch: {
      findFirst: jest.fn().mockResolvedValue({ id: 'b1', name: 'Main' }),
    },
    menuCategory: { findMany: jest.fn().mockResolvedValue(categories) },
    restaurant: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        onlinePriceAdjustKind: 'PERCENT',
        onlinePriceAdjustValue: 0,
        timezone: 'Asia/Kolkata',
      }),
    },
  };
  const allergens = { publicSummaries: jest.fn().mockResolvedValue({}) };
  const svc = new IntegrationsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    allergens as never,
    {} as never,
    {} as never,
  );
  return { svc, prisma };
}

const ctx = { restaurantId: 'r1', branchId: null } as never;

describe('IntegrationsService.getMenu', () => {
  it('selects combo fields and weight pricing for website menus', async () => {
    const { svc, prisma } = build();
    await svc.getMenu(ctx, 'b1');
    const arg = prisma.menuCategory.findMany.mock.calls[0][0];
    const select = arg.include.items.select;
    expect(select.comboMinSelect).toBe(true);
    expect(select.comboMaxSelect).toBe(true);
    expect(select.soldByWeight).toBe(true);
    expect(select.weightPricePerKg).toBe(true);
    expect(select.comboComponents).toBeDefined();
    expect(select.comboComponents.select.componentItemId).toBe(true);
    expect(select.comboComponents.where.componentItem.isActive).toBe(true);
  });

  it('passes combo fields through to the payload', async () => {
    const categories = [
      {
        id: 'c1',
        name: 'Combos',
        items: [
          {
            id: 'i1',
            name: 'Family Feast',
            price: 999,
            comboMinSelect: 2,
            comboMaxSelect: 3,
            comboComponents: [
              {
                componentItemId: 'x1',
                componentItem: { name: 'Pizza', isVeg: true },
              },
            ],
            modifierGroups: [],
          },
        ],
      },
    ];
    const { svc } = build(categories);
    const menu = await svc.getMenu(ctx, 'b1');
    const item = (
      menu as never as { categories: { items: Record<string, unknown>[] }[] }
    ).categories[0].items[0];
    expect(item.comboMinSelect).toBe(2);
    expect(item.comboMaxSelect).toBe(3);
    expect(item.comboComponents).toEqual([
      { componentItemId: 'x1', componentItem: { name: 'Pizza', isVeg: true } },
    ]);
  });
});
