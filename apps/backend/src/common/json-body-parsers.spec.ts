import express from 'express';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureJsonBodyParsers } from './json-body-parsers';

const SECRET = 'test-secret-that-is-long-enough-for-hs256-signing';
// Larger than the 100 kb default, far below the 12 MB AI limit.
const BIG = JSON.stringify({ image: 'x'.repeat(200_000) });

function makeApp() {
  const app = express();
  const fake = {
    use: (...args: Parameters<express.Express['use']>) => app.use(...args),
    useBodyParser: (
      type: string,
      options?: Parameters<typeof express.json>[0],
    ) => {
      if (type !== 'json') throw new Error(`unexpected parser ${type}`);
      app.use(express.json(options));
    },
  } as unknown as NestExpressApplication;
  configureJsonBodyParsers(fake);
  app.post('/api/v1/ai/chat', (req, res) => {
    const body: unknown = req.body;
    res.json({
      parsed:
        typeof body === 'object' &&
        body !== null &&
        Object.keys(body).length > 0,
    });
  });
  app.post('/api/other', (req, res) => {
    res.json({ parsed: !!req.body });
  });
  // Stand in for Nest's exception filter so HttpExceptions keep their status.
  app.use(
    (
      err: { status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      // Express only treats a 4-argument middleware as an error handler.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      _next: express.NextFunction,
    ) => {
      res.status(err.status ?? 500).json({ message: err.message });
    },
  );
  return app;
}

describe('AI body parser is gated by a valid session', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = SECRET;
  });

  const token = (secret = SECRET) =>
    new JwtService({ secret }).sign({ sub: 'user-1' });

  it('rejects the large AI payload without a session cookie', async () => {
    await request(makeApp())
      .post('/api/v1/ai/chat')
      .set('Content-Type', 'application/json')
      .send(BIG)
      .expect(413);
  });

  it('rejects it with a garbage or wrongly signed cookie', async () => {
    for (const cookie of [
      'nodedr_session=not-a-jwt',
      `nodedr_session=${token('another-secret-value-entirely')}`,
    ]) {
      await request(makeApp())
        .post('/api/v1/ai/chat')
        .set('Cookie', cookie)
        .set('Content-Type', 'application/json')
        .send(BIG)
        .expect(413);
    }
  });

  it('accepts it from a validly signed session', async () => {
    const res = await request(makeApp())
      .post('/api/v1/ai/chat')
      .set('Cookie', `nodedr_session=${token()}`)
      .set('Content-Type', 'application/json')
      .send(BIG)
      .expect(200);
    expect(res.body).toEqual({ parsed: true });
  });

  it('keeps the 100 kb limit on every other route, session or not', async () => {
    await request(makeApp())
      .post('/api/other')
      .set('Cookie', `nodedr_session=${token()}`)
      .set('Content-Type', 'application/json')
      .send(BIG)
      .expect(413);
  });

  it('still accepts small AI bodies without a session (the guard answers, not the parser)', async () => {
    const res = await request(makeApp())
      .post('/api/v1/ai/chat')
      .set('Content-Type', 'application/json')
      .send({ message: 'hi' })
      .expect(200);
    expect(res.body).toEqual({ parsed: true });
  });
});
