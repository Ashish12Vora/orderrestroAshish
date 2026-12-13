/* eslint-disable @typescript-eslint/no-unsafe-member-access -- supertest bodies are untyped by design */
// The H1/H2 regressions proven over HTTP, not just at the service/helper level:
//  - H1: PATCH ingredient/supplier must not write currentStock, costPerUnit or
//    branchId even when the request body carries them.
//  - H2: a kitchen user who may record batches but not view reports must not
//    receive stored batch cost/margin; a reporter still does.
// Opt-in:
//   INV_GUARD_E2E=1 DATABASE_URL=... JWT_SECRET=*** npx jest --config ./test/jest-e2e.json --runInBand inventory-guard
import { INestApplication } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

const run = process.env.INV_GUARD_E2E ? describe : describe.skip;
const BRANCH = 'demo-branch';
const q = `?branchId=${BRANCH}`;
const tag = randomUUID().slice(0, 5);

run('Inventory update guard and production cost visibility (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let owner: ReturnType<typeof request.agent>;
  let cook: ReturnType<typeof request.agent>; // KITCHEN_STAFF: record + post, no report
  let otherBranchId: string;
  const id: Record<string, string> = {};

  const item = async (name: string, unit: string, extra: object = {}) =>
    (
      await owner
        .post(`/api/v1/inventory/ingredients${q}`)
        .send({ name: `${name}-${tag}`, unit, ...extra })
        .expect(201)
    ).body.id as string;

  const ingredient = (i: string) =>
    prisma.ingredient.findUniqueOrThrow({ where: { id: i } });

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

    const roles = (await owner.get('/api/v1/users/roles').expect(200)).body as {
      id: string;
      name: string;
    }[];
    const email = `cook-${tag}@demo.local`;
    await owner
      .post('/api/v1/users')
      .send({
        name: `Cook ${tag}`,
        email,
        password: 'Password123!',
        roleId: roles.find((r) => r.name === 'KITCHEN_STAFF')!.id,
        branchIds: [BRANCH],
      })
      .expect(201);
    cook = request.agent(app.getHttpServer());
    await cook
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(201);

    // A second branch in the same restaurant, for the branchId-move attempt.
    const restaurantId = (
      await prisma.branch.findUniqueOrThrow({ where: { id: BRANCH } })
    ).restaurantId;
    const other = await prisma.branch.create({
      data: { restaurantId, name: `Other ${tag}`, isActive: true },
    });
    otherBranchId = other.id;

    id.ing = await item('Flour', 'KG');
    id.ingName = `Flour-${tag}`;

    // Manufacturing on, a costed posted batch for the H2 check.
    await owner
      .patch(`/api/v1/inventory/manufacturing/settings${q}`)
      .send({ enabled: true })
      .expect(200);
    id.rice = await item('Rice', 'KG');
    id.idli = await item('Idli', 'PIECE', { kind: 'PREPARED' });
    await owner
      .post(`/api/v1/inventory/journal/receipts${q}`)
      .send({
        ingredientId: id.rice,
        quantity: '30',
        unit: 'KG',
        unitCost: '60',
      })
      .expect(201);
    const batch = {
      inputs: [{ ingredientId: id.rice, quantity: '6', unit: 'KG' }],
      outputs: [{ ingredientId: id.idli, quantity: '120', unit: 'PIECE' }],
      costing: {
        enabled: true,
        costs: [{ category: 'Labour', amount: '150', included: true }],
      },
      post: true,
    };
    const posted = await cook
      .post(`/api/v1/inventory/production${q}`)
      .send(batch)
      .expect(201);
    id.entry = posted.body.id as string;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('H1: ingredient/supplier PATCH cannot write stock, cost or branch', () => {
    it('refuses to move currentStock or costPerUnit through a PATCH', async () => {
      const before = await ingredient(id.ing);
      await owner
        .patch(`/api/v1/inventory/ingredients/${id.ing}${q}`)
        .send({ name: id.ingName, currentStock: 999999, costPerUnit: 0 })
        .expect(200);
      const after = await ingredient(id.ing);
      expect(Number(after.currentStock)).toBe(Number(before.currentStock));
      expect(Number(after.costPerUnit)).toBe(Number(before.costPerUnit));
    });

    it('refuses to move an ingredient into another branch', async () => {
      await owner
        .patch(`/api/v1/inventory/ingredients/${id.ing}${q}`)
        .send({ name: id.ingName, branchId: otherBranchId })
        .expect(200);
      const after = await ingredient(id.ing);
      expect(after.branchId).toBe(BRANCH);
    });

    it('still applies a legitimate field change', async () => {
      await owner
        .patch(`/api/v1/inventory/ingredients/${id.ing}${q}`)
        .send({ storageLocation: 'Dry store' })
        .expect(200);
      const after = await ingredient(id.ing);
      expect(after.storageLocation).toBe('Dry store');
    });

    it('refuses to move a supplier into another branch', async () => {
      const sup = (
        await owner
          .post(`/api/v1/inventory/suppliers${q}`)
          .send({ name: `Sup ${tag}` })
          .expect(201)
      ).body.id as string;
      await owner
        .patch(`/api/v1/inventory/suppliers/${sup}${q}`)
        .send({ name: `Sup ${tag}`, branchId: otherBranchId })
        .expect(200);
      const after = await prisma.supplier.findUniqueOrThrow({
        where: { id: sup },
      });
      expect(after.branchId).toBe(BRANCH);
    });
  });

  describe('H2: stored batch cost is hidden from a cook', () => {
    it('GET production/:id returns no cost figures to a cook', async () => {
      const res = await cook
        .get(`/api/v1/inventory/production/${id.entry}${q}`)
        .expect(200);
      expect(res.body.totalCost).toBeNull();
      expect(res.body.unitCost).toBeNull();
      expect(res.body.ingredientCost).toBeNull();
      for (const l of res.body.lines ?? []) {
        expect(l.lineCost).toBeNull();
        expect(l.unitRate).toBeNull();
      }
    });

    it('GET production list returns no cost figures to a cook', async () => {
      const res = await cook
        .get(`/api/v1/inventory/production${q}`)
        .expect(200);
      const row = (res.body as { id: string; totalCost: unknown }[]).find(
        (e) => e.id === id.entry,
      );
      expect(row).toBeTruthy();
      expect(row!.totalCost).toBeNull();
    });

    it('the owner (production.report) still sees the cost figures', async () => {
      const res = await owner
        .get(`/api/v1/inventory/production/${id.entry}${q}`)
        .expect(200);
      expect(res.body.totalCost).not.toBeNull();
      expect(res.body.unitCost).not.toBeNull();
    });
  });
});
