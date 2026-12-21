/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return -- hand-built Prisma fake */
import { Prisma } from '@prisma/client';
import { OrdersService } from './orders.service';

const dec = (v: number) => new Prisma.Decimal(v);

interface FakeItem {
  id: string;
  orderId: string;
  menuItemId: string;
  nameSnapshot: string;
  unitPriceSnapshot: unknown;
  taxRateSnapshot: unknown;
  recipeVersion: number | null;
  weightGrams: number | null;
  weightPricePerKgSnapshot: unknown;
  grossWeightGrams: number | null;
  tareWeightGrams: number | null;
  quantity: number;
  lineTotal: unknown;
  kitchenNote: string | null;
  seatNumber: number | null;
  allergyNote: string | null;
  status: string;
  portion: string | null;
  portionRatio: unknown;
  courseId: string | null;
  courseNameSnapshot: string | null;
  modifiers: {
    modifierId: string;
    nameSnapshot: string;
    priceAdjSnapshot: unknown;
  }[];
}

const line = (over: Partial<FakeItem> & { id: string }): FakeItem => ({
  orderId: 'src',
  menuItemId: 'm1',
  nameSnapshot: over.id,
  unitPriceSnapshot: dec(100),
  taxRateSnapshot: dec(10),
  recipeVersion: 1,
  weightGrams: null,
  weightPricePerKgSnapshot: null,
  grossWeightGrams: null,
  tareWeightGrams: null,
  quantity: 1,
  lineTotal: dec(100),
  kitchenNote: null,
  seatNumber: null,
  allergyNote: null,
  status: 'NEW',
  portion: null,
  portionRatio: null,
  courseId: null,
  courseNameSnapshot: null,
  modifiers: [],
  ...over,
});

function build(started = false, withKot = false) {
  const sourceItems: FakeItem[] = [
    line({
      id: 'a',
      nameSnapshot: 'Pizza',
      quantity: 2,
      lineTotal: dec(200),
      modifiers: [
        {
          modifierId: 'x1',
          nameSnapshot: 'Extra cheese',
          priceAdjSnapshot: dec(20),
        },
      ],
    }),
    line({ id: 'b', nameSnapshot: 'Cola', quantity: 1, lineTotal: dec(100) }),
  ];
  const targetItems: FakeItem[] = [
    line({
      id: 'c',
      orderId: 'tgt',
      nameSnapshot: 'Fries',
      quantity: 1,
      lineTotal: dec(50),
    }),
  ];
  const orders: Record<string, any> = {
    src: {
      id: 'src',
      branchId: 'b1',
      orderNumber: 'S-1',
      status: 'OPEN',
      type: 'DINE_IN',
      channel: 'STAFF',
      items: sourceItems,
      payments: [],
    },
    tgt: {
      id: 'tgt',
      branchId: 'b1',
      orderNumber: 'T-9',
      status: 'OPEN',
      type: 'DINE_IN',
      channel: 'STAFF',
      items: targetItems,
      payments: [],
    },
  };
  const totalsUpdates = new Map<string, any>();
  let created = 0;

  const tx: any = {
    order: {
      findUnique: jest.fn(async () => ({
        serviceChargePercentSnapshot: 0,
        serviceChargeFlatSnapshot: 0,
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      update: jest.fn(async ({ where, data }: any) => {
        totalsUpdates.set(where.id, data);
        return orders[where.id];
      }),
    },
    orderItem: {
      findMany: jest.fn(async ({ where }: any) => {
        if (where?.id?.in) {
          return sourceItems.filter((i) => where.id.in.includes(i.id));
        }
        return [...sourceItems, ...targetItems].filter(
          (i) => i.orderId === where.orderId,
        );
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const item = [...sourceItems, ...targetItems].find(
          (i) => i.id === where.id,
        );
        if (!item) throw new Error(`unknown item ${where.id}`);
        Object.assign(item, data);
        return item;
      }),
      create: jest.fn(async ({ data }: any) => {
        created += 1;
        const item: FakeItem = {
          ...line({ id: `moved-${created}` }),
          orderId: data.orderId,
          menuItemId: data.menuItemId,
          nameSnapshot: data.nameSnapshot,
          quantity: data.quantity,
          lineTotal: data.lineTotal,
          modifiers: data.modifiers.create.map((m: any) => ({
            modifierId: m.modifier.connect.id,
            nameSnapshot: m.nameSnapshot,
            priceAdjSnapshot: m.priceAdjSnapshot,
          })),
        };
        targetItems.push(item);
        return item;
      }),
    },
    kotItem: {
      // Batched reads (transfer preload): the started-guard query carries a
      // distinct select; the ticket-items query filters by orderItemId.in.
      findMany: jest.fn(async ({ where, select }: any) => {
        if (select?.orderItemId) {
          return started && where?.orderItemId?.in?.includes('a')
            ? [{ orderItemId: 'a' }]
            : [];
        }
        return withKot && where?.orderItemId?.in?.includes('a')
          ? [
              {
                id: 'ki1',
                orderItemId: 'a',
                status: 'NEW',
                kot: {
                  id: 'sk1',
                  courseId: null,
                  stationId: null,
                  courseNameSnapshot: null,
                  status: 'NEW',
                },
              },
            ]
          : [];
      }),
      update: jest.fn(async () => ({})),
      create: jest.fn(async () => ({})),
    },
    kot: {
      findFirst: jest.fn(async () => null),
      count: jest.fn(async () => 0),
      create: jest.fn(async () => ({ id: 'tk1' })),
      findMany: jest.fn(async () => []),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
  };

  const prisma: any = {
    order: {
      findFirst: jest.fn(async ({ where }: any) => orders[where.id] ?? null),
    },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };

  const audit = { record: jest.fn(async () => undefined) };
  const svc = new OrdersService(
    prisma,
    { emitToBranch: jest.fn() } as never,
    {} as never,
    {} as never,
    audit as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  jest.spyOn(svc, 'getOrder').mockResolvedValue({ id: 'tgt' } as never);
  return { svc, sourceItems, targetItems, totalsUpdates, audit, tx };
}

describe('transferOrderItems', () => {
  it('moves a whole line to the destination bill and recomputes both totals', async () => {
    const { svc, sourceItems, totalsUpdates, audit } = build();
    await svc.transferOrderItems('b1', 'src', 'staff-1', {
      targetOrderId: 'tgt',
      items: [{ itemId: 'a', quantity: 2 }],
    });
    expect(
      sourceItems.filter((i) => i.orderId === 'src').map((i) => i.id),
    ).toEqual(['b']);
    expect(sourceItems.find((i) => i.id === 'a')?.orderId).toBe('tgt');
    expect(Number(totalsUpdates.get('src').subtotal)).toBe(100);
    expect(Number(totalsUpdates.get('tgt').subtotal)).toBe(250);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'order.items_transferred',
        metadata: expect.objectContaining({
          fromOrderNumber: 'S-1',
          toOrderNumber: 'T-9',
        }),
      }),
    );
  });

  it('moves part of a line with copied snapshots and modifiers', async () => {
    const { svc, sourceItems, targetItems } = build();
    await svc.transferOrderItems('b1', 'src', 'staff-1', {
      targetOrderId: 'tgt',
      items: [{ itemId: 'a', quantity: 1 }],
    });
    const a = sourceItems.find((i) => i.id === 'a');
    expect(a?.quantity).toBe(1);
    expect(Number(a?.lineTotal)).toBe(100);
    const moved = targetItems.find((i) => i.nameSnapshot === 'Pizza');
    expect(moved?.quantity).toBe(1);
    expect(Number(moved?.lineTotal)).toBe(100);
    expect(moved?.modifiers).toEqual([
      {
        modifierId: 'x1',
        nameSnapshot: 'Extra cheese',
        priceAdjSnapshot: expect.anything(),
      },
    ]);
  });

  it('refuses to leave the source bill empty', async () => {
    const { svc } = build();
    await expect(
      svc.transferOrderItems('b1', 'src', 'staff-1', {
        targetOrderId: 'tgt',
        items: [
          { itemId: 'a', quantity: 2 },
          { itemId: 'b', quantity: 1 },
        ],
      }),
    ).rejects.toThrow(/Leave at least one item/);
  });

  it('refuses a line the kitchen has already started', async () => {
    const { svc, tx } = build(true);
    await expect(
      svc.transferOrderItems('b1', 'src', 'staff-1', {
        targetOrderId: 'tgt',
        items: [{ itemId: 'a', quantity: 1 }],
      }),
    ).rejects.toThrow(/kitchen has already started/);
    expect(tx.orderItem.update).not.toHaveBeenCalled();
  });

  it('moves pending ticket items onto a destination ticket', async () => {
    const { svc, tx } = build(false, true);
    await svc.transferOrderItems('b1', 'src', 'staff-1', {
      targetOrderId: 'tgt',
      items: [{ itemId: 'a', quantity: 2 }],
    });
    expect(tx.kot.create).toHaveBeenCalledTimes(1);
    expect(tx.kotItem.update).toHaveBeenCalledWith({
      where: { id: 'ki1' },
      data: { kotId: 'tk1' },
    });
  });

  it('refuses transferring to the same bill', async () => {
    const { svc } = build();
    await expect(
      svc.transferOrderItems('b1', 'src', 'staff-1', {
        targetOrderId: 'src',
        items: [{ itemId: 'a', quantity: 1 }],
      }),
    ).rejects.toThrow(/different bill/);
  });
});
