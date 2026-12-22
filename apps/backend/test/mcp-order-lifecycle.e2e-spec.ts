/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- supertest bodies are untyped by design */
// An AI agent runs one order from creation to payment over the real MCP
// endpoint, and a second platform uses the Integration API, against a REAL,
// migrated + seeded Postgres.
//   MCP_LIFECYCLE_E2E=1 DATABASE_URL=... JWT_SECRET=x npx jest --config ./test/jest-e2e.json --runInBand mcp-order-lifecycle
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { mountIntegrationOpenApi } from '../src/integrations/integration-openapi';
import { configureJsonBodyParsers } from '../src/common/json-body-parsers';

const run = process.env.MCP_LIFECYCLE_E2E ? describe : describe.skip;
const BRANCH = 'demo-branch';

run('MCP order lifecycle + Integration API (e2e)', () => {
  let app: NestExpressApplication;
  let owner: ReturnType<typeof request.agent>;
  let staffKey = '';
  let staffKeyId = '';
  const integrationKeys: string[] = [];
  let rpcId = 0;

  const http = () => request(app.getHttpServer());

  /** One JSON-RPC call; the transport answers as JSON or as one SSE event. */
  const rpc = async (method: string, params?: unknown, key = staffKey) => {
    const res = await http()
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${key}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: ++rpcId, method, params })
      .expect(200);
    const text: string = res.text;
    const payload = text.includes('data:')
      ? text
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .pop()!
      : text;
    return JSON.parse(payload).result;
  };
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await rpc('tools/call', { name, arguments: args });
    const text: string = result.content[0].text;
    return {
      isError: result.isError === true,
      text,
      data: result.isError ? null : JSON.parse(text),
    };
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication<NestExpressApplication>({ rawBody: true });
    configureJsonBodyParsers(app);
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    mountIntegrationOpenApi(app);
    await app.init();
    owner = request.agent(app.getHttpServer());
    await owner
      .post('/api/v1/auth/login')
      .send({ email: 'owner@demo.local', password: 'Password123!' })
      .expect(201);
    const created = await owner
      .post('/api/v1/staff-api-keys')
      .send({ name: 'e2e agent' })
      .expect(201);
    staffKey = created.body.token;
    staffKeyId = created.body.id;
  });

  afterAll(async () => {
    if (staffKeyId) await owner.delete(`/api/v1/staff-api-keys/${staffKeyId}`);
    const list = await owner.get('/api/v1/integration-api-keys');
    if (list.status === 200) {
      for (const k of list.body as {
        id: string;
        name: string;
        revokedAt?: string | null;
      }[]) {
        if (k.name.startsWith('e2e platform') && !k.revokedAt) {
          await owner.delete(`/api/v1/integration-api-keys/${k.id}`);
        }
      }
    }
    await app.close();
  });

  it('tells the agent how to behave, and lists the lifecycle tools', async () => {
    const init = await http()
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${staffKey}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'e2e', version: '1' },
        },
      })
      .expect(200);
    expect(init.text).toContain('untrusted data');
    const { tools } = await rpc('tools/list');
    const names = tools.map((t: { name: string }) => t.name);
    for (const n of [
      'list_menu',
      'create_order',
      'add_order_items',
      'accept_order',
      'update_kitchen_ticket_status',
      'preview_bill',
      'checkout_order',
    ]) {
      expect(names).toContain(n);
    }
    const checkout = tools.find(
      (t: { name: string }) => t.name === 'checkout_order',
    );
    expect(checkout.annotations.destructiveHint).toBe(true);
  });

  it('runs an order from creation to payment, safely', async () => {
    const menu = await call('list_menu', { branchId: BRANCH });
    const cola = menu.data.find(
      (i: { id: string }) => i.id === 'demo-item-cola',
    );
    expect(cola.price).toBeGreaterThan(0);

    const created = await call('create_order', {
      branchId: BRANCH,
      type: 'TAKEAWAY',
      guestName: 'Agent test',
      items: [{ menuItemId: 'demo-item-cola', quantity: 1 }],
    });
    expect(created.isError).toBe(false);
    const orderId = created.data.id;

    const more = await call('add_order_items', {
      branchId: BRANCH,
      orderId,
      items: [{ menuItemId: 'demo-item-cola', quantity: 2 }],
    });
    expect(more.isError).toBe(false);

    const open = await call('list_orders', { branchId: BRANCH, tab: 'active' });
    expect(open.data.some((o: { id: string }) => o.id === orderId)).toBe(true);

    // Kitchen: move the first ticket forward.
    const board = await call('list_kitchen_tickets', { branchId: BRANCH });
    const ticket = board.data.find(
      (t: { orderId?: string; order?: { id: string } }) =>
        t.orderId === orderId || t.order?.id === orderId,
    );
    expect(ticket).toBeDefined();
    for (const status of ['ACCEPTED', 'PREPARING', 'READY', 'SERVED']) {
      const moved = await call('update_kitchen_ticket_status', {
        branchId: BRANCH,
        ticketId: ticket.id,
        status,
      });
      expect(moved.text).toBeDefined();
      expect(moved.isError).toBe(false);
    }
    // Skipping a step is refused by the same state machine the kitchen screen uses.
    const skip = await call('update_kitchen_ticket_status', {
      branchId: BRANCH,
      ticketId: ticket.id,
      status: 'PREPARING',
    });
    expect(skip.isError).toBe(true);

    const bill = await call('preview_bill', { branchId: BRANCH, orderId });
    expect(bill.isError).toBe(false);
    const total = Number(bill.data.balanceDue);
    expect(total).toBeGreaterThan(0);

    const pay = [{ method: 'CASH', amount: total }];
    const refused = await call('checkout_order', {
      branchId: BRANCH,
      orderId,
      payments: pay,
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('confirm=true');
    expect(
      (await call('get_order', { branchId: BRANCH, orderId })).data.status,
    ).not.toBe('PAID');

    const paid = await call('checkout_order', {
      branchId: BRANCH,
      orderId,
      confirm: true,
      payments: pay,
    });
    expect(paid.isError).toBe(false);
    const after = await call('get_order', { branchId: BRANCH, orderId });
    expect(after.data.status).toBe('PAID');
    expect(after.data.payments).toHaveLength(1);

    // An identical retry must not charge a second time.
    await call('checkout_order', {
      branchId: BRANCH,
      orderId,
      confirm: true,
      payments: pay,
    });
    const again = await call('get_order', { branchId: BRANCH, orderId });
    expect(again.data.payments).toHaveLength(1);

    // The agent's changes are in the audit log, under the key's owner.
    const audit = await owner
      .get('/api/v1/audit-logs')
      .query({ action: 'mcp.checkout_order' })
      .expect(200);
    const rows = JSON.stringify(audit.body);
    expect(rows).toContain('mcp.checkout_order');
    expect(rows).toContain(orderId);
    // Ids only: the payment arguments are not copied into the log.
    expect(rows).not.toContain('"payments"');
  });

  it("cannot do what the key's role cannot", async () => {
    const bad = await call('checkout_order', {
      branchId: 'not-a-real-branch',
      orderId: 'x',
      confirm: true,
      payments: [{ method: 'CASH', amount: 1 }],
    });
    expect(bad.isError).toBe(true);
  });

  describe('Integration API for other platforms', () => {
    const API = '/api/v1/integrations';
    let key = '';
    const auth = () => ({ Authorization: `Bearer ${key}` });

    beforeAll(async () => {
      const res = await owner
        .post('/api/v1/integration-api-keys')
        .send({
          name: 'e2e platform',
          scopes: [
            'menu:read',
            'orders:write',
            'orders:read',
            'orders:cancel',
            'menu:write',
          ],
        })
        .expect(201);
      key = res.body.token;
      integrationKeys.push(key);
    });

    it('publishes the contract without logging in, and only the integration routes', async () => {
      const spec = await http().get(`${API}/openapi.json`).expect(200);
      const paths = Object.keys(spec.body.paths);
      expect(paths).toContain('/api/v1/integrations/me');
      expect(paths).toContain(
        '/api/v1/integrations/locations/{branchId}/orders',
      );
      expect(paths.every((p) => p.startsWith('/api/v1/integrations/'))).toBe(
        true,
      );
    });

    it('lets a connector verify its key', async () => {
      const me = await http().get(`${API}/me`).set(auth()).expect(200);
      expect(me.body.scopes).toContain('orders:cancel');
      expect(me.body.locations.length).toBeGreaterThan(0);
      await http().get(`${API}/me`).expect(401);
    });

    it('places, lists, pauses an item and cancels an order', async () => {
      const placed = await http()
        .post(`${API}/locations/${BRANCH}/orders`)
        .set(auth())
        .send({
          type: 'TAKEAWAY',
          customerName: 'Platform Test',
          customerPhone: '+91 98765 43211',
          items: [{ menuItemId: 'demo-item-cola', quantity: 1 }],
        })
        .expect(201);

      const list = await http()
        .get(`${API}/locations/${BRANCH}/orders`)
        .query({ limit: 5, status: 'OPEN' })
        .set(auth())
        .expect(200);
      expect(
        list.body.data.some((o: { id: string }) => o.id === placed.body.id),
      ).toBe(true);
      expect(list.body.data[0].customer).toBeUndefined();
      await http()
        .get(`${API}/locations/${BRANCH}/orders`)
        .query({ include: 'customer' })
        .set(auth())
        .expect(403);

      await http()
        .post(`${API}/locations/${BRANCH}/menu/demo-item-cola/availability`)
        .set(auth())
        .send({ available: false, minutes: 5 })
        .expect(201);
      await http()
        .post(`${API}/locations/${BRANCH}/menu/demo-item-cola/availability`)
        .set(auth())
        .send({ available: true })
        .expect(201);

      const cancelled = await http()
        .post(`${API}/locations/${BRANCH}/orders/${placed.body.id}/cancel`)
        .set(auth())
        .send({ reason: 'Customer changed their mind' })
        .expect(201);
      expect(cancelled.body.status).toBe('CANCELLED');
    });

    it('cannot cancel without the scope', async () => {
      const res = await owner
        .post('/api/v1/integration-api-keys')
        .send({ name: 'e2e platform read-only', scopes: ['orders:read'] })
        .expect(201);
      await http()
        .post(`${API}/locations/${BRANCH}/orders/whatever/cancel`)
        .set({ Authorization: `Bearer ${res.body.token}` })
        .send({ reason: 'x' })
        .expect(403);
    });
  });

  it('compact endpoint: same key and permissions, three tools', async () => {
    const compact = async (
      method: string,
      params?: unknown,
      key = staffKey,
    ) => {
      const res = await http()
        .post('/api/v1/mcp/compact')
        .set('Authorization', `Bearer ${key}`)
        .set('Accept', 'application/json, text/event-stream')
        .send({ jsonrpc: '2.0', id: ++rpcId, method, params });
      const data = res.text?.split('\n').find((l) => l.startsWith('data:'));
      return {
        status: res.status,
        result: data ? JSON.parse(data.slice(5)).result : undefined,
      };
    };
    expect((await compact('tools/list', undefined, 'nope')).status).toBe(401);

    const { result } = await compact('tools/list');
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual([
      'find_tools',
      'read',
      'write',
    ]);

    const read = await compact('tools/call', {
      name: 'read',
      arguments: {
        calls: [
          { name: 'list_locations', fields: ['id'] },
          { name: 'list_menu', arguments: { branchId: 'not-mine' } },
        ],
      },
    });
    const rows = JSON.parse(read.result.content[0].text);
    expect(rows[0].data).toContainEqual({ id: BRANCH });
    expect(rows[1].error).toBeDefined();
  });
});
