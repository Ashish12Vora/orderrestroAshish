/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- supertest bodies are untyped by design */
// Add-branch API against a REAL, migrated + seeded Postgres. Opt-in:
//   BRANCHES_E2E=1 DATABASE_URL=... JWT_SECRET=x npm run test:e2e -- branches-create
// Uses the seeded demo restaurant (owner@demo.local / Password123!).
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

const run = process.env.BRANCHES_E2E ? describe : describe.skip;

run('Add branch API (e2e)', () => {
  let app: INestApplication<App>;
  let owner: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api', { exclude: [] });
    await app.init();
    owner = request.agent(app.getHttpServer());
    await owner
      .post('/api/v1/auth/login')
      .send({ email: 'owner@demo.local', password: 'Password123!' })
      .expect(201);
  });
  afterAll(async () => {
    await app.close();
  });

  it('adds a branch with a copy of the menu and lists it', async () => {
    const name = `E2E branch ${Date.now()}`;
    const res = await owner
      .post('/api/v1/branches')
      .send({ name, copyFromBranchId: 'demo-branch', copyMenu: true })
      .expect(201);
    expect(res.body.branch.name).toBe(name);
    expect(res.body.copiedItems).toBeGreaterThan(0);
    const list = await owner.get('/api/v1/branches').expect(200);
    expect(list.body.some((b: { id: string }) => b.id === res.body.branch.id)).toBe(true);
  });

  it('rejects a blank name and a source branch that does not exist', async () => {
    await owner.post('/api/v1/branches').send({ name: '  ' }).expect(400);
    await owner
      .post('/api/v1/branches')
      .send({ name: 'x', copyFromBranchId: 'nope', copyMenu: true })
      .expect(404);
  });

  it('refuses an unauthenticated caller', async () => {
    await request(app.getHttpServer()).post('/api/v1/branches').send({ name: 'x' }).expect(401);
  });
});
