/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- hand-built Prisma fakes */
import { BadRequestException } from '@nestjs/common';
import { MydataService, type MydataSender } from './mydata.service';

const config = {
  get: () => 'test-secret',
  getOrThrow: () => 'test-secret',
} as never;
const audit = { record: jest.fn() } as never;

function order(
  over: Record<string, unknown> = {},
  settings: Record<string, unknown> | null = {},
) {
  return {
    id: 'o1',
    orderNumber: 'ORD-1',
    branchId: 'b1',
    subtotal: 12.4,
    discountAmount: 0,
    deliveryFee: 0,
    serviceChargeAmount: 0,
    totalAmount: 12.4,
    loyaltyDiscountAmount: 0,
    items: [{ lineTotal: 12.4, taxRateSnapshot: 24 }],
    payments: [{ method: 'CARD', amount: 12.4 }],
    branch: {
      restaurantId: 'r1',
      country: 'GR',
      taxId: 'EL123456789',
      restaurant: {
        legalName: 'Test AE',
        name: 'Test',
        timezone: 'Europe/Athens',
        currency: 'EUR',
      },
      mydataSettings: settings && {
        branchId: 'b1',
        enabled: true,
        environment: 'TEST',
        seriesPrefix: 'A',
        nextNumber: 5,
        nextRefundNumber: 1,
        establishment: 0,
        vatCategories: null,
        ...settings,
      },
    },
    ...over,
  };
}

function build(o: ReturnType<typeof order>) {
  const records: any[] = [];
  const tx: any = {
    order: { findUniqueOrThrow: jest.fn(async () => o) },
    mydataSettings: {
      update: jest.fn(async () => ({ nextNumber: 6, nextRefundNumber: 2 })),
    },
    mydataRecord: {
      findFirst: jest.fn(
        async ({ where }: any) =>
          records.find(
            (r) =>
              (!where.refundId || r.refundId === where.refundId) &&
              (!where.invoiceType || r.invoiceType === where.invoiceType) &&
              (!where.orderId || r.orderId === where.orderId),
          ) ?? null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const r = {
          id: `r${records.length + 1}`,
          status: 'PENDING',
          attempts: 0,
          ...data,
        };
        records.push(r);
        return r;
      }),
    },
  };
  return { svc: new MydataService({} as never, config, audit), tx, records };
}

describe('MydataService records', () => {
  it('does nothing outside Greece or when off', async () => {
    const off = build(order({}, { enabled: false }));
    expect(await off.svc.recordPaidOrder(off.tx, 'o1')).toBeNull();
    const nonGr = order();
    nonGr.branch.country = 'ES';
    const b = build(nonGr);
    expect(await b.svc.recordPaidOrder(b.tx, 'o1')).toBeNull();
    const none = build(order({}, null));
    expect(await none.svc.recordPaidOrder(none.tx, 'o1')).toBeNull();
  });

  it('writes a retail receipt with the VAT number stripped of its prefix', async () => {
    const b = build(order());
    const r = await b.svc.recordPaidOrder(b.tx, 'o1');
    expect(r).toMatchObject({
      invoiceType: '11.1',
      series: 'A',
      number: 5,
      totalCents: 1240,
      status: 'PENDING',
      currency: 'EUR',
    });
    expect(r?.xml).toContain('<vatNumber>123456789</vatNumber>');
    expect(r?.xml).toContain('<type>5</type>');
  });

  it('is idempotent per order', async () => {
    const b = build(order());
    const a = await b.svc.recordPaidOrder(b.tx, 'o1');
    const c = await b.svc.recordPaidOrder(b.tx, 'o1');
    expect(c).toBe(a);
    expect(b.records).toHaveLength(1);
  });

  it('never blocks the sale: an unmapped VAT rate is stored as a visible rejection', async () => {
    const o = order();
    o.items[0].taxRateSnapshot = 5;
    const b = build(o);
    const r = await b.svc.recordPaidOrder(b.tx, 'o1');
    expect(r).toMatchObject({ status: 'REJECTED', xml: '' });
    expect(r?.errorText).toMatch(/5% VAT rate/);
  });

  it('refund credits a share of the sale against the original receipt', async () => {
    const b = build(order());
    await b.svc.recordPaidOrder(b.tx, 'o1');
    const r = await b.svc.recordRefund(b.tx, 'o1', 'rf1', 6.2);
    expect(r).toMatchObject({
      invoiceType: '11.4',
      series: 'AR',
      totalCents: -620,
      refundId: 'rf1',
    });
    expect(await b.svc.recordRefund(b.tx, 'o1', 'rf1', 6.2)).toBe(r);
  });

  it('skips a refund when the sale was never reported', async () => {
    const b = build(order());
    expect(await b.svc.recordRefund(b.tx, 'o1', 'rf1', 1)).toBeNull();
  });
});

describe('MydataService submit', () => {
  function sendHarness(
    result: Awaited<ReturnType<MydataSender>>,
    row: Record<string, unknown> = {},
  ) {
    const svc0 = new MydataService({} as never, config, audit);
    const sealed = (svc0 as any).seal('KEY123', 'b1');
    const rec: any = {
      id: 'r1',
      branchId: 'b1',
      status: 'PENDING',
      attempts: 0,
      invoiceType: '11.1',
      environment: 'TEST',
      xml: '<x/>',
      orderId: 'o1',
      ...row,
    };
    const updates: any[] = [];
    const prisma: any = {
      mydataRecord: {
        findUnique: jest.fn(async () => rec),
        findFirst: jest.fn(async () => ({ mark: '400001' })),
        findMany: jest.fn(async () => [rec]),
        update: jest.fn(async ({ data }: any) => {
          updates.push(data);
          Object.assign(rec, data);
          return rec;
        }),
      },
      mydataSettings: {
        findUnique: jest.fn(async () => ({
          aadeUserId: 'user1',
          subscriptionKeyEncrypted: new Uint8Array(sealed),
        })),
      },
    };
    const svc = new MydataService(prisma, config, audit);
    const sender = jest.fn(async () => result);
    svc.sender = sender as never;
    return { svc, sender, updates };
  }

  it('marks a document accepted and keeps the mark and QR; the key is decrypted for AADE', async () => {
    const h = sendHarness({
      state: 'ACCEPTED',
      mark: '400009',
      uid: 'U',
      qrUrl: 'https://q',
    });
    expect(await h.svc.submitAll()).toBe(1);
    expect(h.updates[0]).toMatchObject({
      status: 'ACCEPTED',
      mark: '400009',
      qrUrl: 'https://q',
    });
    expect(h.sender).toHaveBeenCalledWith(
      'TEST',
      { userId: 'user1', key: 'KEY123' },
      '<x/>',
    );
  });

  it('retries with a delay, then rejects after a final answer', async () => {
    const h = sendHarness({ state: 'RETRY', errorText: 'down' });
    await h.svc.submitAll();
    expect(h.updates[0]).toMatchObject({ status: 'ERROR', attempts: 1 });
    expect(h.updates[0].nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    const r = sendHarness({
      state: 'REJECTED',
      errorCode: '203',
      errorText: 'bad',
    });
    await r.svc.submitAll();
    expect(r.updates[0]).toMatchObject({
      status: 'REJECTED',
      errorCode: '203',
    });
  });

  it('gives up after the maximum number of attempts', async () => {
    const h = sendHarness(
      { state: 'RETRY', errorText: 'down' },
      { attempts: 19 },
    );
    await h.svc.submitAll();
    expect(h.updates[0].status).toBe('REJECTED');
  });

  it('inserts the original mark into a credit note before sending', async () => {
    const h = sendHarness(
      { state: 'ACCEPTED', mark: '5' },
      { invoiceType: '11.4', xml: '<invoiceHeader><a/></invoiceHeader>' },
    );
    await h.svc.submitAll();
    expect((h.sender.mock.calls[0] as any)[2]).toContain(
      '<correlatedInvoices>400001</correlatedInvoices>',
    );
  });
});

describe('MydataService settings', () => {
  it('refuses to switch on while something is missing', async () => {
    const prisma: any = {
      branch: {
        findFirst: jest.fn(async () => ({
          country: 'GR',
          taxId: '12',
          restaurant: { legalName: 'X', name: 'X' },
        })),
      },
      mydataSettings: { findUnique: jest.fn(async () => null) },
    };
    const svc = new MydataService(prisma, config, audit);
    await expect(
      svc.saveSettings('r1', 'u1', 'b1', {
        enabled: true,
        environment: 'TEST',
        aadeUserId: '',
        seriesPrefix: 'A',
        establishment: 0,
        vatCategories: { '24': 1 },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('vatNumber strips EL/GR prefixes and spaces', () => {
    expect(MydataService.vatNumber(' el 123 456 789 ')).toBe('123456789');
    expect(MydataService.vatNumber('GR123456789')).toBe('123456789');
    expect(MydataService.vatNumber(null)).toBe('');
  });
});
