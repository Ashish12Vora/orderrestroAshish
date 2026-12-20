/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- supertest bodies are untyped by design */
// Outbound webhooks reach a REAL local HTTP receiver and the HMAC verifies with an independent
// implementation (not the app's own verifySignature), against a migrated + seeded Postgres.
//   WEBHOOK_DELIVERY_E2E=1 WEBHOOKS_ALLOW_PRIVATE=true WEBHOOKS_ALLOW_INSECURE=true DATABASE_URL=... JWT_SECRET=x \
//     npx jest --config ./test/jest-e2e.json --runInBand webhook-delivery
import { createHmac } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { WebhooksService } from '../src/modules/webhooks/webhooks.service';
import { configureJsonBodyParsers } from '../src/common/json-body-parsers';

const run = process.env.WEBHOOK_DELIVERY_E2E ? describe : describe.skip;
const q = '?branchId=demo-branch';

interface Hit {
  headers: http.IncomingHttpHeaders;
  body: string;
}

run('webhook delivery to a real receiver (e2e)', () => {
  let app: NestExpressApplication;
  let owner: ReturnType<typeof request.agent>;
  let receiver: http.Server;
  let url = '';
  const hits: Hit[] = [];
  let endpointId = '';
  let secret = '';

  /** Independent verifier: Stripe-style `t=<s>,v1=<hmac-sha256 of "<t>.<body>">`. */
  const verify = (hit: Hit) => {
    const sig = String(hit.headers['x-orderrestro-signature']);
    const t = /t=(\d+)/.exec(sig)![1];
    const v1 = /v1=([0-9a-f]+)/.exec(sig)![1];
    const expected = createHmac('sha256', secret)
      .update(`${t}.${hit.body}`)
      .digest('hex');
    return { ok: expected === v1, ageSeconds: Date.now() / 1000 - Number(t) };
  };

  // The receiver is a loopback http:// server, which the SSRF guard refuses by default. Allow it for
  // THIS file only and restore afterwards, so the other e2e suites (run in the same process in CI)
  // still see the guard on.
  const saved = {
    priv: process.env.WEBHOOKS_ALLOW_PRIVATE,
    insecure: process.env.WEBHOOKS_ALLOW_INSECURE,
  };
  const restore = (k: string, v: string | undefined) => {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };

  beforeAll(async () => {
    process.env.WEBHOOKS_ALLOW_PRIVATE = 'true';
    process.env.WEBHOOKS_ALLOW_INSECURE = 'true';
    receiver = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        hits.push({ headers: req.headers, body });
        res.statusCode = 204;
        res.end();
      });
    });
    await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;

    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication<NestExpressApplication>();
    configureJsonBodyParsers(app);
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    await app.init();
    owner = request.agent(app.getHttpServer());
    await owner
      .post('/api/v1/auth/login')
      .send({ email: 'owner@demo.local', password: 'Password123!' })
      .expect(201);
    const created = await owner
      .post('/api/v1/webhooks')
      .send({ url, events: ['order.created'], description: 'e2e receiver' })
      .expect(201);
    endpointId = created.body.id;
    secret = created.body.secret;
  });

  afterAll(async () => {
    if (endpointId) await owner.delete(`/api/v1/webhooks/${endpointId}`);
    await app.close();
    await new Promise((r) => receiver.close(r));
    restore('WEBHOOKS_ALLOW_PRIVATE', saved.priv);
    restore('WEBHOOKS_ALLOW_INSECURE', saved.insecure);
  });

  it('delivers the test event with a valid signature', async () => {
    const res = await owner
      .post(`/api/v1/webhooks/${endpointId}/test`)
      .expect(201);
    expect(res.body).toMatchObject({ status: 'SUCCESS', lastStatusCode: 204 });
    const hit = hits.find((h) => h.headers['x-orderrestro-event'] === 'test')!;
    expect(hit).toBeDefined();
    expect(JSON.parse(hit.body).event).toBe('test');
    expect(verify(hit).ok).toBe(true);
    expect(verify(hit).ageSeconds).toBeLessThan(30);
    expect(hit.headers['user-agent']).toBe('OrderRestro-Webhooks/1');
  });

  it('delivers a real order.created, and a tampered body fails verification', async () => {
    const menu = await owner.get(`/api/v1/menu/items${q}`).expect(200);
    const item = (menu.body.items ?? menu.body).find(
      (m: { isAvailable?: boolean }) => m.isAvailable !== false,
    );
    await owner
      .post(`/api/v1/orders${q}`)
      .send({
        type: 'TAKEAWAY',
        items: [{ menuItemId: item.id, quantity: 1, modifierIds: [] }],
      })
      .expect(201);
    // The worker ticks every 10 s; run the due deliveries now instead of waiting.
    const svc = app.get(WebhooksService);
    // The order emits fire-and-forget, so poll until the queued row has been delivered.
    const find = () =>
      hits.find((h) => h.headers['x-orderrestro-event'] === 'order.created');
    for (let i = 0; i < 20 && !find(); i++) {
      await svc.tick();
      if (!find()) await new Promise((r) => setTimeout(r, 250));
    }
    const hit = find();
    expect(hit).toBeDefined();
    expect(verify(hit!).ok).toBe(true);
    expect(JSON.parse(hit!.body).event).toBe('order.created');
    expect(
      verify({ ...hit!, body: hit!.body.replace('order', 'ordeR') }).ok,
    ).toBe(false);
    const deliveries = await owner
      .get(`/api/v1/webhooks/${endpointId}/deliveries`)
      .expect(200);
    expect(
      deliveries.body.some(
        (d: { event: string; status: string }) =>
          d.event === 'order.created' && d.status === 'SUCCESS',
      ),
    ).toBe(true);
  });
});
