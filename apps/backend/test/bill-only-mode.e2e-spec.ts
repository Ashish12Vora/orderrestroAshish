/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- supertest bodies are untyped by design */
// BILL_ONLY ticket mode end to end against a REAL, migrated + seeded Postgres.
// Opt-in:
//   BILL_ONLY_E2E=1 DATABASE_URL=... JWT_SECRET=x npx jest --config ./test/jest-e2e.json bill-only-mode
// Covers the concerns from maintainer review #187:
//   1. the setting can actually be changed (permission check + audit)
//   2. counter-only (BILL_ONLY) orders create no KOT on ANY channel
//   3. the full order lifecycle (cancel, checkout) works with zero KOTs
//   4. a scheduled bill-only order is not re-released / re-notified
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { OrdersService } from './../src/modules/orders/orders.service';

const run = process.env.BILL_ONLY_E2E ? describe : describe.skip;
const BRANCH = 'demo-branch';
const q = `?branchId=${BRANCH}`;
const tag = randomUUID().slice(0, 6);

type Agent = ReturnType<typeof request.agent>;
type Kot = { id: string; status: string };
type Order = {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: string;
};

run('BILL_ONLY ticket mode (e2e)', () => {
  let app: INestApplication<App>;
  let owner: Agent;
  let cashier: Agent;

  const api = (a: Agent) => ({
    get: (p: string) => a.get(`/api/v1${p}`),
    post: (p: string, b?: object) => a.post(`/api/v1${p}`).send(b),
    patch: (p: string, b?: object) => a.patch(`/api/v1${p}`).send(b),
  });
  const o = () => api(owner);
  let menuItemId: string;

  const kotsOf = async (orderId: string): Promise<Kot[]> =>
    (await o().get(`/orders/${orderId}${q}`).expect(200)).body.kots;

  const newOrder = async (
    channel: 'STAFF' | 'ONLINE',
    extra: object = {},
  ): Promise<Order> => {
    // Staff orders go through the authenticated /orders endpoint. Online/QR/
    // kiosk orders go through the public endpoint with a QR token — the
    // service stamps channel = ONLINE server-side.
    if (channel === 'STAFF') {
      const res = await o().post(`/orders${q}`, {
        type: 'TAKEAWAY',
        items: [{ menuItemId, quantity: 1, modifierIds: [] }],
        ...extra,
      });
      if (res.status !== 201) throw new Error(JSON.stringify(res.body));
      return res.body as Order;
    }
    // Online/QR/kiosk orders: call the service directly with channel=ONLINE
    // (the public endpoint requires a table session; the channel is what
    // matters for the ticket gate).
    const me = (await o().get('/auth/me').expect(200)).body.user as {
      id: string;
    };
    const created = await app.get(OrdersService).createOrder(
      BRANCH,
      me.id,
      {
        type: 'TAKEAWAY',
        items: [{ menuItemId, quantity: 1, modifierIds: [] }],
        ...extra,
      } as never,
      { channel: 'ONLINE' },
    );
    return created as unknown as Order;
  };

  const setTicketMode = async (mode: 'KDS' | 'BILL_ONLY') => {
    const res = await o().patch(`/settings/branch${q}`, { ticketMode: mode });
    expect(res.status).toBe(200);
    expect(res.body.ticketMode).toBe(mode);
  };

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

    owner = request.agent(app.getHttpServer());
    await owner
      .post('/api/v1/auth/login')
      .send({ email: 'owner@demo.local', password: 'Password123!' })
      .expect(201);

    // A cashier (no settings.manage) must not be able to change the mode.
    const roles = (await o().get('/users/roles').expect(200)).body as {
      id: string;
      name: string;
    }[];
    const email = `cashier-bo-${tag}@demo.local`;
    await o()
      .post('/users', {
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

    const cats = (await o().get(`/menu/categories${q}`).expect(200)).body;
    menuItemId = (
      await o()
        .post(`/menu/items${q}`, {
          categoryId: cats[0].id,
          name: `BillOnly-${tag}`,
          price: 100,
          taxRatePercent: 0,
        })
        .expect(201)
    ).body.id as string;
  });

  afterAll(async () => {
    // Always restore the branch to KDS so later suites are unaffected.
    if (owner) await setTicketMode('KDS').catch(() => undefined);
    await app.close();
  });

  it('requires settings.manage to change ticketMode (RBAC)', async () => {
    await setTicketMode('KDS');
    const res = await api(cashier).patch(`/settings/branch${q}`, {
      ticketMode: 'BILL_ONLY',
    });
    expect(res.status).toBe(403);
  });

  it('defaults to KDS: a staff order gets kitchen tickets', async () => {
    await setTicketMode('KDS');
    const order = await newOrder('STAFF');
    expect((await kotsOf(order.id)).length).toBeGreaterThan(0);
  });

  it('BILL_ONLY: staff POS orders create no kitchen ticket, and the mode is audited', async () => {
    await setTicketMode('BILL_ONLY');
    const order = await newOrder('STAFF');
    expect(await kotsOf(order.id)).toEqual([]);
    // settings change is recorded in the audit trail
    const audit = (await o().get(`/audit-logs${q}&limit=50`).expect(200)).body;
    expect(JSON.stringify(audit)).toContain('settings.branch_updated');
  });

  it('BILL_ONLY: online / QR / kiosk orders create NO kitchen ticket either (counter-only, all channels)', async () => {
    await setTicketMode('BILL_ONLY');
    const order = await newOrder('ONLINE');
    expect(await kotsOf(order.id)).toEqual([]);
  });

  it('BILL_ONLY: a bill-only order can be cancelled with zero KOTs', async () => {
    await setTicketMode('BILL_ONLY');
    const order = await newOrder('STAFF');
    expect(await kotsOf(order.id)).toEqual([]);
    const res = await o().post(`/orders/${order.id}/cancel${q}`, {
      reason: 'Counter guest left',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('CANCELLED');
    expect(res.body.cancelReason).toBe('Counter guest left');
  });

  it('BILL_ONLY: a bill-only order can be paid in full with zero KOTs', async () => {
    await setTicketMode('BILL_ONLY');
    const order = await newOrder('STAFF');
    expect(await kotsOf(order.id)).toEqual([]);
    const preview = (
      await o()
        .post(`/orders/${order.id}/bill-preview${q}`)
        .send({})
        .expect(201)
    ).body;
    const res = await o().post(`/orders/${order.id}/checkout${q}`, {
      payments: [{ method: 'CASH', amount: Number(preview.totalDue) }],
    });
    expect(res.status).toBe(201);
    expect(res.body.settlement.fullyPaid).toBe(true);
    expect(res.body.status).toBe('PAID');
  });

  it('BILL_ONLY: a scheduled staff order is released once and never re-notified', async () => {
    await setTicketMode('BILL_ONLY');
    const due = new Date(Date.now() + 15 * 60_000).toISOString();
    const order = await newOrder('STAFF', { scheduledFor: due });
    expect(await kotsOf(order.id)).toEqual([]);

    // Run the scheduler twice; the bill-only order must be skipped both times
    // and must never gain a KOT.
    const scheduler = app.get(OrdersService);
    await scheduler.releaseDueScheduledOrders();
    await scheduler.releaseDueScheduledOrders();
    expect(await kotsOf(order.id)).toEqual([]);
    // scheduledFor was cleared so it is no longer due
    const fresh = (await o().get(`/orders/${order.id}${q}`).expect(200)).body;
    expect(fresh.scheduledFor).toBeFalsy();
  });
});
