/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- supertest bodies are untyped by design */
// Discount cap, mandatory reason and part/over payment recorded through the
// real HTTP API and database. Opt-in:
//   DISCOUNT_E2E=1 DATABASE_URL=... JWT_SECRET=x npx jest --config ./test/jest-e2e.json --runInBand discount-guard
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

const run = process.env.DISCOUNT_E2E ? describe : describe.skip;
const BRANCH = 'demo-branch';
const q = `?branchId=${BRANCH}`;
const tag = randomUUID().slice(0, 6);

run('Discount guardrails and payment recording (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let owner: ReturnType<typeof request.agent>;
  let cashier: ReturnType<typeof request.agent>;
  let menuItemId: string;
  let restaurantId: string;

  const newOrder = async (price?: number) => {
    const res = await owner
      .post(`/api/v1/orders${q}`)
      .send({
        type: 'TAKEAWAY',
        guestName: 'Walk-in',
        items: [{ menuItemId, quantity: 1, modifierIds: [] }],
      })
      .expect(201);
    void price;
    return res.body as { id: string };
  };
  const checkout = (
    a: ReturnType<typeof request.agent>,
    id: string,
    body: object,
  ) => a.post(`/api/v1/orders/${id}/checkout${q}`).send(body);
  const setPolicy = (max: number, requireReason: boolean) =>
    owner
      .patch('/api/v1/settings/restaurant')
      .send({
        maxManualDiscountPercent: max,
        requireDiscountReason: requireReason,
      })
      .expect(200);

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 60,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api', { exclude: [] });
    await app.init();
    prisma = app.get(PrismaService);

    owner = request.agent(app.getHttpServer());
    await owner
      .post('/api/v1/auth/login')
      .send({ email: 'owner@demo.local', password: 'Password123!' })
      .expect(201);
    restaurantId = (
      await prisma.branch.findUniqueOrThrow({ where: { id: BRANCH } })
    ).restaurantId;

    const roles = (await owner.get('/api/v1/users/roles').expect(200)).body as {
      id: string;
      name: string;
    }[];
    const email = `cashier-${tag}@demo.local`;
    await owner
      .post('/api/v1/users')
      .send({
        name: `Cashier ${tag}`,
        email,
        password: 'Password123!',
        roleId: roles.find((r) => r.name === 'CASHIER')!.id,
        branchIds: [BRANCH],
      })
      .expect(201);
    cashier = request.agent(app.getHttpServer());
    await cashier
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(201);

    const cats = (await owner.get(`/api/v1/menu/categories${q}`).expect(200))
      .body;
    menuItemId = (
      await owner
        .post(`/api/v1/menu/items${q}`)
        .send({
          categoryId: cats[0].id,
          name: `Thali-${tag}`,
          price: 350,
          taxRatePercent: 0,
        })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await prisma.restaurant.update({
      where: { id: restaurantId },
      data: { maxManualDiscountPercent: 100, requireDiscountReason: false },
    });
    await app.close();
  });

  it('defaults to no cap and no mandatory reason', async () => {
    await setPolicy(100, false);
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      discountPercent: 50,
      payments: [{ method: 'CASH', amount: 175 }],
    });
    expect(res.status).toBe(201);
    expect(Number(res.body.totalAmount)).toBe(175);
  });

  it('refuses a cashier discount above the cap, allows it for the owner', async () => {
    await setPolicy(10, false);
    const o = await newOrder();
    const blocked = await checkout(cashier, o.id, {
      discountPercent: 20,
      payments: [{ method: 'CASH', amount: 280 }],
    });
    expect(blocked.status).toBe(400);
    expect(blocked.body.message).toMatch(/above 10%/);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status,
    ).toBe('OPEN');

    const ok = await checkout(owner, o.id, {
      discountPercent: 20,
      discountReason: 'Owner comp',
      payments: [{ method: 'CASH', amount: 280 }],
    });
    expect(ok.status).toBe(201);
  });

  it('measures a flat discount against the cap too', async () => {
    await setPolicy(10, false);
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      discountFlat: 100, // 28.6% of 350
      payments: [{ method: 'CASH', amount: 250 }],
    });
    expect(res.status).toBe(400);
  });

  it('requires and stores a reason when configured', async () => {
    await setPolicy(100, true);
    const o = await newOrder();
    const missing = await checkout(cashier, o.id, {
      discountPercent: 10,
      payments: [{ method: 'CASH', amount: 315 }],
    });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toMatch(/reason/i);

    const ok = await checkout(cashier, o.id, {
      discountPercent: 10,
      discountReason: 'Regular guest',
      payments: [{ method: 'CASH', amount: 315 }],
    });
    expect(ok.status).toBe(201);
    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: o.id },
    });
    expect(stored.discountReason).toBe('Regular guest');
    expect(Number(stored.discountAmount)).toBe(35);
  });

  it('does not demand a reason when there is no discount', async () => {
    await setPolicy(100, true);
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      payments: [{ method: 'CASH', amount: 350 }],
    });
    expect(res.status).toBe(201);
  });

  it('records 300 on a 350 bill as partial, never as paid', async () => {
    await setPolicy(100, false);
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      allowPartial: true,
      amountToPay: 300,
      payments: [{ method: 'CASH', amount: 300 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('OPEN');
    expect(res.body.settlement).toMatchObject({
      amountDue: 350,
      amountPaid: 300,
      balanceDue: 50,
      fullyPaid: false,
    });
    const rows = await prisma.payment.findMany({ where: { orderId: o.id } });
    expect(rows.map((p) => Number(p.amount))).toEqual([300]);

    const rest = await checkout(cashier, o.id, {
      payments: [{ method: 'UPI', amount: 50 }],
    });
    expect(rest.status).toBe(201);
    expect(rest.body.status).toBe('PAID');
  });

  it('stores 350 applied, 400 tendered and 50 change for excess cash', async () => {
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      payments: [{ method: 'CASH', amount: 350, tendered: 400 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.settlement).toMatchObject({
      balanceDue: 0,
      changeDue: 50,
      fullyPaid: true,
    });
    const [p] = await prisma.payment.findMany({ where: { orderId: o.id } });
    expect([
      Number(p.amount),
      Number(p.tendered),
      Number(p.changeGiven),
    ]).toEqual([350, 400, 50]);
  });

  // The screen/till guard from 6a797ef. These are the two ways a client can
  // still get it wrong, and both must be refused before anything is stored.
  it('refuses a part payment that does not state the amount collected', async () => {
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      allowPartial: true,
      // amountToPay deliberately omitted: the old POS build did exactly this.
      payments: [{ method: 'CASH', amount: 100 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/part payment needs the amount/i);
    expect(await prisma.payment.count({ where: { orderId: o.id } })).toBe(0);
  });

  it('refuses when the stated amount and the payment disagree', async () => {
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      allowPartial: true,
      // The "€21.39 shown, €10.69 booked" case: same shape, different numbers.
      amountToPay: 21.39,
      payments: [{ method: 'CARD', amount: 10.69 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(
      /does not match the payment being recorded/i,
    );
    expect(await prisma.payment.count({ where: { orderId: o.id } })).toBe(0);
  });

  it('still accepts a stated part payment that matches', async () => {
    const o = await newOrder();
    const res = await checkout(cashier, o.id, {
      allowPartial: true,
      amountToPay: 100,
      payments: [{ method: 'CASH', amount: 100 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.settlement).toMatchObject({
      amountDue: 350,
      amountPaid: 100,
      balanceDue: 250,
      fullyPaid: false,
    });
  });

  // A split-group payment is naturally a part of the bill, so the server forces
  // allowPartial on internally. A client that sends splitGroupId but no
  // allowPartial/amountToPay must therefore still be accepted — otherwise the
  // guard would break "Split between guests".
  it('does not demand an amount for a split-group payment', async () => {
    const second = (
      await owner
        .post(`/api/v1/menu/items${q}`)
        .send({
          categoryId: (
            await owner.get(`/api/v1/menu/categories${q}`).expect(200)
          ).body[0].id,
          name: `Thali-B-${tag}`,
          price: 350,
          taxRatePercent: 0,
        })
        .expect(201)
    ).body.id;

    const order = (
      await owner.post(`/api/v1/orders${q}`).send({
        type: 'TAKEAWAY',
        guestName: 'Split table',
        items: [
          { menuItemId, quantity: 1, modifierIds: [] },
          { menuItemId: second, quantity: 1, modifierIds: [] },
        ],
      })
    ).body as { id: string };
    expect(order.id).toBeTruthy();

    const detail = (
      await owner.get(`/api/v1/orders/${order.id}${q}`).expect(200)
    ).body as { items: { id: string }[] };
    const itemIds = detail.items.map((i) => i.id);
    expect(itemIds).toHaveLength(2);

    const saved = (
      await owner
        .put(`/api/v1/orders/${order.id}/split${q}`)
        .send({
          groups: [
            { label: 'Anna', itemIds: [itemIds[0]] },
            { label: 'Ben', itemIds: [itemIds[1]] },
          ],
        })
        .expect(200)
    ).body as { groups: { id: string; label: string; balance: number }[] };
    const anna = saved.groups.find((g) => g.label === 'Anna');
    if (!anna) throw new Error('split group Anna was not saved');

    // No allowPartial and no amountToPay: exactly what the split panel sends.
    const res = await checkout(cashier, order.id, {
      splitGroupId: anna.id,
      payments: [{ method: 'CARD', amount: 350 }],
      requestId: randomUUID(),
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('OPEN');
    expect(res.body.settlement.splitBalanceAfter).toBe(0);
  });

  // Tapping an already-paid group sends splitGroupId with an empty payment
  // list (the panel keeps paid groups visible). Nothing is booked, so there is
  // no amount to declare — this must stay a harmless no-op, not a 400.
  it('treats an empty split-group checkout as a no-op, not a part payment', async () => {
    const third = (
      await owner
        .post(`/api/v1/menu/items${q}`)
        .send({
          categoryId: (
            await owner.get(`/api/v1/menu/categories${q}`).expect(200)
          ).body[0].id,
          name: `Thali-C-${tag}`,
          price: 120,
          taxRatePercent: 0,
        })
        .expect(201)
    ).body.id;

    const order = (
      await owner.post(`/api/v1/orders${q}`).send({
        type: 'TAKEAWAY',
        guestName: 'Tap paid group',
        items: [
          { menuItemId, quantity: 1, modifierIds: [] },
          { menuItemId: third, quantity: 1, modifierIds: [] },
        ],
      })
    ).body as { id: string };

    const detail = (
      await owner.get(`/api/v1/orders/${order.id}${q}`).expect(200)
    ).body as { items: { id: string }[] };
    const itemIds = detail.items.map((i) => i.id);

    const saved = (
      await owner
        .put(`/api/v1/orders/${order.id}/split${q}`)
        .send({
          groups: [
            { label: 'Anna', itemIds: [itemIds[0]] },
            { label: 'Ben', itemIds: [itemIds[1]] },
          ],
        })
        .expect(200)
    ).body as { groups: { id: string; label: string; balance: number }[] };
    const anna = saved.groups.find((g) => g.label === 'Anna');
    if (!anna) throw new Error('split group Anna was not saved');

    // Pay Anna's share in full.
    await checkout(cashier, order.id, {
      splitGroupId: anna.id,
      payments: [{ method: 'CARD', amount: Number(anna.balance) }],
      requestId: randomUUID(),
    }).expect(201);

    const before = await prisma.payment.count({
      where: { orderId: order.id },
    });

    // Now tap her again: empty payments, no amountToPay, allowPartial implied.
    const again = await checkout(cashier, order.id, {
      splitGroupId: anna.id,
      allowPartial: true,
      payments: [],
      requestId: randomUUID(),
    });
    expect(again.status).toBeLessThan(400);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(
      before,
    );
  });
});
