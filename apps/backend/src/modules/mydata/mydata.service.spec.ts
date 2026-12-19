/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await */
// myDATA (AADE, Greece) — fiscal record creation and submission.
//
// These tests cover the parts that must never regress, because a mistake here
// is a tax-compliance defect, not a UI bug:
//   - the fiscal record is written as PENDING inside the checkout transaction,
//     with per-line VAT derived from each item's tax snapshot;
//   - sandbox receipts are never mixed into a production submission run;
//   - a failing submission increments retryCount and only moves to FAILED at
//     MAX_RETRIES, so a provider outage does not silently drop a receipt;
//   - nothing is submitted at all while the integration is disabled.
//
// Network is stubbed via global.fetch. No real CloudCashbox call is made.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { MyDataService } from './mydata.service';

const SANDBOX_URL = 'https://pos-api-sandbox.fiskaltrust.cloud';
const PROD_URL = 'https://pos-api.fiskaltrust.cloud';

const COUNTRY_GR = 0x4752000000000000n;
// Version nibble sits in bits 61-64 (0x0000_2000_0000_0000). The older
// 0x2000_0000_0000_0000 mask set bit 62 and corrupted the country code to
// 0x6752, which fiskaltrust rejects as an invalid case value.
const CHARGE_ITEM_BASE = COUNTRY_GR | 0x0000200000000010n;
const RECEIPT_CASE_POS_RECEIPT = COUNTRY_GR | 0x0000200000000001n;
const PAY_CASH = COUNTRY_GR | 0x0000200000000001n;
// Item-level IsReturn/IsRefund: gggg 0x0002.
const ITEM_RETURN_FLAG = 0x0000000000020000n;

/** VAT nibble derived by the service for a Greek tax rate. */
const VAT_NORMAL = 3n; // 24%

function config(over: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    MYDATA_ENABLED: 'true',
    MYDATA_PROVIDER_URL: SANDBOX_URL,
    MYDATA_API_KEY: 'test-api-key',
    MYDATA_VAT_NUMBER: 'EL123456789',
    // Key material for the settings encryption (same fallback chain as prod).
    JWT_SECRET: 'test-jwt-secret',
    ...over,
  };
  return {
    get: (k: string) => values[k],
    getOrThrow: (k: string) => {
      const v = values[k];
      if (v === undefined) throw new Error(`missing ${k}`);
      return v;
    },
  };
}

function build(over: Record<string, string | undefined> = {}) {
  const prisma = {
    // No DB-stored settings: every legacy test exercises the env-fallback path.
    myDataSettings: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({}),
    },
    myDataReceipt: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({}),
      // cancelReceipt flips SUBMITTED→CANCELLED via an atomic CAS (BSI F3).
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(0),
      // sendPending groups PENDING rows per branch (branch-scoped credentials).
      groupBy: jest.fn().mockResolvedValue([{ branchId: 'b1' }]),
    },
    // submitReceipt reads the real tax rates from the order when a queued
    // receipt carries no VATRate (see the VATRate resolution comment there).
    orderItem: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    // stats() resolves the restaurant's branches as its tenant boundary.
    branch: {
      findMany: jest.fn().mockResolvedValue([{ id: 'b1' }]),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const svc = new MyDataService(
    prisma as never,
    config(over) as never,
    audit as never,
  );
  return { svc, prisma, audit };
}

const order = {
  id: 'o1',
  orderNumber: 'ORD-1001',
  branchId: 'b1',
  totalAmount: 124,
  updatedAt: new Date('2026-11-24T10:00:00Z'),
  table: { number: 'T4' },
  items: [
    { nameSnapshot: 'Souvlaki', lineTotal: 100, taxRateSnapshot: 24 },
    { nameSnapshot: 'Water', lineTotal: 24, taxRateSnapshot: 0 },
  ],
  payments: [{ method: 'CASH', amount: 124 }],
};

function txWith(value: unknown = order) {
  const create = jest.fn().mockResolvedValue({});
  const findFirst = jest.fn().mockResolvedValue(null);
  return {
    tx: {
      order: { findUniqueOrThrow: jest.fn().mockResolvedValue(value) },
      myDataReceipt: { create, findFirst },
    } as never,
    create,
    findFirst,
  };
}

describe('MyDataService — config gates', () => {
  it('is enabled only when the flag is true and a key is present', () => {
    expect(build().svc.isEnabled).toBe(true);
    expect(build({ MYDATA_ENABLED: 'false' }).svc.isEnabled).toBe(false);
    expect(build({ MYDATA_API_KEY: undefined }).svc.isEnabled).toBe(false);
  });

  it('detects sandbox by provider URL', () => {
    expect(build().svc.isSandbox).toBe(true);
    expect(build({ MYDATA_PROVIDER_URL: PROD_URL }).svc.isSandbox).toBe(false);
  });

  it('detects the sandbox host case-insensitively and through extra path segments', () => {
    // A hand-written URL with capitals or a trailing path used to be read as
    // production while receipts created from it were stamped sandbox=true.
    const variants = [
      'https://POS-API-SANDBOX.fiskaltrust.cloud',
      'https://pos-api-sandbox.fiskaltrust.cloud/',
      '  https://pos-api-sandbox.fiskaltrust.cloud  ',
    ];
    for (const url of variants) {
      expect(build({ MYDATA_PROVIDER_URL: url }).svc.isSandbox).toBe(true);
    }
    // A URL with surrounding whitespace is trimmed before parsing, so the
    // padded form must not fall through to the raw-substring path.
    expect(
      build({
        MYDATA_PROVIDER_URL: '  https://pos-api-sandbox.fiskaltrust.cloud  ',
      }).svc.isSandbox,
    ).toBe(true);
  });
});

describe('MyDataService.recordPaidOrder', () => {
  it('writes a PENDING fiscal record inside the transaction', async () => {
    const { svc } = build();
    const { tx, create } = txWith();
    await svc.recordPaidOrder(tx, 'o1');

    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data.orderId).toBe('o1');
    expect(data.status).toBe('PENDING');
    expect(data.receiptCase).toBe(RECEIPT_CASE_POS_RECEIPT);
    expect(data.totalAmount).toBe(124);
    expect(data.tableArea).toBe('T4');
  });

  it('stamps the sandbox flag from the provider URL, so prod never picks it up', async () => {
    const sandboxCreate = txWith();
    await build().svc.recordPaidOrder(sandboxCreate.tx, 'o1');
    expect(sandboxCreate.create.mock.calls[0][0].data.sandbox).toBe(true);

    const prodCreate = txWith();
    await build({ MYDATA_PROVIDER_URL: PROD_URL }).svc.recordPaidOrder(
      prodCreate.tx,
      'o1',
    );
    expect(prodCreate.create.mock.calls[0][0].data.sandbox).toBe(false);
  });

  it('maps each Greek VAT rate to its rate code and transmits the real rate', async () => {
    const { svc } = build();
    const { tx, create } = txWith({
      ...order,
      items: [
        { nameSnapshot: 'A', lineTotal: 10, taxRateSnapshot: 24 },
        { nameSnapshot: 'B', lineTotal: 10, taxRateSnapshot: 13 },
        { nameSnapshot: 'C', lineTotal: 10, taxRateSnapshot: 6 },
        { nameSnapshot: 'D', lineTotal: 10, taxRateSnapshot: 0 },
      ],
      payments: [{ method: 'CASH', amount: 40 }],
    });
    await svc.recordPaidOrder(tx, 'o1');

    const data = create.mock.calls[0][0].data;
    const chargeItems = JSON.parse(data.chargeItems);

    // The V nibble must carry a real rate code. An explicit 0 ("Unknown") is
    // rejected by the middleware with "The VAT Rate ... with VAT type
    // 0x0000-Unknown ... is not supported", so the code is derived from the
    // percentage: 24 -> Normal(3), 13 -> Discounted-1(1), 6 -> Discounted-2(2),
    // 0 -> Zero(7).
    expect(
      chargeItems.map((ci: { ftChargeItemCase: string }) =>
        (BigInt(ci.ftChargeItemCase) & 0xfn).toString(),
      ),
    ).toEqual(['3', '1', '2', '7']);

    for (const ci of chargeItems) {
      expect(BigInt(ci.ftChargeItemCase) & CHARGE_ITEM_BASE).toBe(
        CHARGE_ITEM_BASE,
      );
    }

    // The percentage itself must survive untouched — the middleware validates
    // it against its own rate table.
    expect(chargeItems.map((ci: { VATRate: number }) => ci.VATRate)).toEqual([
      24, 13, 6, 0,
    ]);
  });

  it('records cash and card payments as distinct pay item cases', async () => {
    const { svc } = build();
    const { tx, create } = txWith({
      ...order,
      payments: [
        { method: 'CASH', amount: 100 },
        { method: 'CARD', amount: 24 },
      ],
    });
    await svc.recordPaidOrder(tx, 'o1');

    const payItems = JSON.parse(create.mock.calls[0][0].data.payItems);
    expect(payItems).toHaveLength(2);
    expect(payItems[0].ftPayItemCase).not.toBe(payItems[1].ftPayItemCase);
  });

  it('reports an IRIS payment as its own pay item case, not as a card', async () => {
    const { svc } = build();
    const { tx, create } = txWith({
      ...order,
      payments: [{ method: 'IRIS', amount: 124 }],
    });
    await svc.recordPaidOrder(tx, 'o1');

    const payItems = JSON.parse(create.mock.calls[0][0].data.payItems);
    expect(payItems).toHaveLength(1);

    // PP=0A is the bank-transfer byte; the country code (0x4752) and the
    // version nibble (0x2000) must survive, so the case reads
    // 0x4752_2000_0000_000A.
    expect(payItems[0].ftPayItemCase).toBe('5139205309155246090');
    expect(BigInt(payItems[0].ftPayItemCase)).not.toBe(
      BigInt('5139205309155246084'), // PAY_CARD
    );

    // The description selects the IRIS sub-type of PP=0A. Without it the
    // middleware falls back to the generic domestic default instead of IRIS.
    expect(payItems[0].Description).toBe('IRIS');
  });

  it('keeps the payment type byte correct for every tender', async () => {
    const { svc } = build();
    const { tx, create } = txWith({
      ...order,
      payments: [
        { method: 'CASH', amount: 40 },
        { method: 'CARD', amount: 30 },
        { method: 'IRIS', amount: 30 },
        { method: 'UPI', amount: 24 },
      ],
    });
    await svc.recordPaidOrder(tx, 'o1');

    const payItems = JSON.parse(create.mock.calls[0][0].data.payItems);
    const ppOf = (pi: { ftPayItemCase: string }) =>
      Number(BigInt(pi.ftPayItemCase) & 0xffn);

    // PP=01 cash, PP=04 POS/e-POS, PP=0A bank transfer. UPI is an account
    // transfer, not a card payment — filing it under the card's mandatory
    // payment type 7 misfiled the receipt (BSI 2026-12-19 HIGH); it and
    // IRIS/BANK_TRANSFER/WALLET all go out as bank transfer (type 8).
    expect(payItems.map(ppOf)).toEqual([0x01, 0x04, 0x0a, 0x0a]);
    expect(payItems[2].Description).toBe('IRIS');
    // Only IRIS is renamed; the other descriptions stay the enum name.
    expect(
      payItems.map((pi: { Description: string }) => pi.Description),
    ).toEqual(['CASH', 'CARD', 'IRIS', 'UPI']);
  });

  it('attaches terminal signature data to the paying pay item', async () => {
    const { svc } = build();
    const aade = {
      aadeProviderSignature: 'MEUCIDuAb04dX6PTi1eI1LY=',
      aadeTransactionId: '400012345678901',
    };
    const { tx, create } = txWith({
      ...order,
      payments: [
        {
          method: 'CARD',
          amount: 124,
          aadeSignatureData: JSON.stringify(aade),
        },
        { method: 'CASH', amount: 10 },
        // Corrupt terminal data must not take the checkout down.
        { method: 'CARD', amount: 5, aadeSignatureData: '{not-json' },
      ],
      allowPartial: true,
    });
    await svc.recordPaidOrder(tx, 'o1');

    const payItems = JSON.parse(create.mock.calls[0][0].data.payItems);
    // Generic aadeSignatureData shape — the Middleware reads it
    // case-insensitively from ftPayItemCaseData and transmits both values
    // with the document.
    expect(payItems[0].ftPayItemCaseData).toEqual({ aadeSignatureData: aade });
    // A tender without terminal data carries no empty shell.
    expect(payItems[1].ftPayItemCaseData).toBeUndefined();
    // A corrupt row is dropped, the payment itself still fiscalises.
    expect(payItems[2].ftPayItemCaseData).toBeUndefined();
    expect(payItems[2].Amount).toBe(5);
  });

  it('refunds an IRIS payment as IRIS', async () => {
    const { svc } = build();
    const create = jest.fn().mockResolvedValue({});
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'sale-1',
        orderNumber: 'ORD-1001',
        mark: '400',
      });
    const tx = {
      order: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'o1',
          orderNumber: 'ORD-1001',
          branchId: 'b1',
          totalAmount: 124,
          items: [
            {
              id: 'i1',
              nameSnapshot: 'Souvlaki',
              lineTotal: 124,
              quantity: 1,
              taxRateSnapshot: 24,
            },
          ],
        }),
      },
      myDataReceipt: { create, findFirst },
    } as never;

    await svc.recordRefund(tx, 'o1', 'r1', 124, 'IRIS');

    const payItems = JSON.parse(create.mock.calls[0][0].data.payItems);
    expect(payItems[0].Description).toBe('IRIS');
    // Same payment type as the original document, plus the return flag.
    expect(Number(BigInt(payItems[0].ftPayItemCase) & 0xffn)).toBe(0x0a);
    expect(BigInt(payItems[0].ftPayItemCase) & ITEM_RETURN_FLAG).toBe(
      ITEM_RETURN_FLAG,
    );
  });

  it('does nothing when the integration is disabled', async () => {
    const { svc } = build({ MYDATA_ENABLED: 'false' });
    const { tx, create } = txWith();
    await svc.recordPaidOrder(tx, 'o1');
    expect(create).not.toHaveBeenCalled();
  });

  it('does not write a second record for an order that already has one', async () => {
    const { svc } = build();
    const { tx, create, findFirst } = txWith();
    findFirst.mockResolvedValue({ id: 'existing' });

    await svc.recordPaidOrder(tx, 'o1');

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId: 'o1', status: { not: 'CANCELLED' } },
      }),
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('excludes cancelled records from the duplicate check', async () => {
    // A cancel legitimately adds a second row, so a CANCELLED original must not
    // block re-recording - but a live PENDING/SUBMITTED one must.
    const { svc } = build();
    const { tx, findFirst } = txWith();
    await svc.recordPaidOrder(tx, 'o1');
    const where = findFirst.mock.calls[0][0].where;
    expect(where.status).toEqual({ not: 'CANCELLED' });
  });
});

describe('MyDataService.sendPending', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('never sends when disabled', async () => {
    const { svc, prisma } = build({ MYDATA_ENABLED: 'false' });
    global.fetch = jest.fn();
    await svc.sendPending();
    expect(prisma.myDataReceipt.findMany).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('reads the branch batch without a sandbox filter, then compares the stored stamp', async () => {
    const { svc, prisma } = build();
    global.fetch = jest.fn();
    await svc.sendPending();
    expect(prisma.myDataReceipt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Branch-scoped: credentials (and their provider URL) are per branch.
        // The sandbox test happens per row against the stored flag, not in the
        // WHERE clause: a recomputed flag dropped receipts when it disagreed.
        where: { status: 'PENDING', branchId: 'b1' },
      }),
    );
  });

  it('never submits a receipt stamped for the other environment', async () => {
    const { svc, prisma } = build(); // env = sandbox
    global.fetch = jest.fn();
    const base = {
      id: 'r1',
      orderNumber: 'ORD-1001',
      receiptCase: RECEIPT_CASE_POS_RECEIPT,
      amounts: '[]',
      chargeItems: '[]',
      payItems: '[]',
      tableArea: null,
      totalAmount: 124,
      cbReceiptMoment: new Date(),
      retryCount: 0,
    };
    prisma.myDataReceipt.findMany.mockResolvedValue([
      { ...base, id: 'prod', sandbox: false },
    ]);
    await svc.sendPending();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(prisma.myDataReceipt.update).not.toHaveBeenCalled();
  });

  it('marks a submitted receipt SUBMITTED and stores MARK', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r1',
        orderNumber: 'ORD-1001',
        sandbox: true,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: 'T4',
        totalAmount: 124,
        cbReceiptMoment: new Date(),
        retryCount: 0,
      },
    ]);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ftSignatures: [
          {
            ftSignatureType: 0x14,
            ftSignature: 'MARK123',
            ftSignatureCaption: 'invoiceMark',
            ftSignatureFormat: 2,
          },
        ],
        ftReceiptIdentification: 'ft2BC#685',
        ftQueueItemID: 'qitem-uuid-0008',
        ftQueueRow: 7,
        ftReceiptMoment: '2026-11-24T10:01:00Z',
      }),
    });

    await svc.sendPending();

    expect(prisma.myDataReceipt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'r1' },
        data: expect.objectContaining({
          status: 'SUBMITTED',
          mark: 'MARK123',
          ftReceiptIdentification: 'ft2BC#685',
          ftQueueItemID: 'qitem-uuid-0008',
          ftQueueRow: 7,
        }),
      }),
    );
  });

  it('submits the stored terminal signature inside ftPayItemCaseData', async () => {
    // The checkout stores the pair as a nested object on the queued pay item
    // (recordPaidOrder writes { aadeSignatureData: {...} } into the payItems
    // JSON). parseAadeSignatureData used to accept only a JSON *string*, so
    // every stored signature was re-read as undefined and type 7/8 receipts
    // reached AADE unsigned — the whole 7d72a2b feature was inert.
    const { svc, prisma } = build();
    const aade = {
      aadeProviderSignature: 'MEUCIDuAb04dX6PTi1eI1LY=',
      aadeTransactionId: '400012345678901',
    };
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r1',
        orderId: 'o1',
        orderNumber: 'ORD-1001',
        sandbox: true,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: '[]',
        chargeItems: JSON.stringify([
          {
            Quantity: 1,
            Description: 'Souvlaki',
            Amount: 124,
            VATRate: 24,
            Position: 1,
          },
        ]),
        payItems: JSON.stringify([
          {
            Description: 'CARD',
            Amount: 124,
            Position: 1,
            ftPayItemCase: (COUNTRY_GR | 0x0000200000000004n).toString(),
            ftPayItemCaseData: { aadeSignatureData: aade },
          },
        ]),
        tableArea: null,
        totalAmount: 124,
        cbReceiptMoment: new Date(),
        retryCount: 0,
      },
    ]);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ftSignatures: [
          {
            ftSignatureType: 0x14,
            ftSignature: 'MARK123',
            ftSignatureCaption: 'invoiceMark',
            ftSignatureFormat: 2,
          },
        ],
      }),
    });
    global.fetch = fetchMock;

    await svc.sendPending();

    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.cbPayItems[0].ftPayItemCaseData).toEqual({
      aadeSignatureData: aade,
    });
  });

  it('still accepts a bare pair string from an older queued row', async () => {
    // Rows queued before the nested write shape carry the bare pair as a
    // JSON string. Both spellings must survive to the submission.
    const { svc, prisma } = build();
    const aade = {
      aadeProviderSignature: 'OLD-SIG=',
      aadeTransactionId: '400000000000009',
    };
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r2',
        orderId: 'o1',
        orderNumber: 'ORD-1002',
        sandbox: true,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: '[]',
        chargeItems: JSON.stringify([
          {
            Quantity: 1,
            Description: 'X',
            Amount: 10,
            VATRate: 24,
            Position: 1,
          },
        ]),
        payItems: JSON.stringify([
          {
            Description: 'CARD',
            Amount: 10,
            Position: 1,
            ftPayItemCase: (COUNTRY_GR | 0x0000200000000004n).toString(),
            ftPayItemCaseData: JSON.stringify(aade),
          },
        ]),
        tableArea: null,
        totalAmount: 10,
        cbReceiptMoment: new Date(),
        retryCount: 0,
      },
    ]);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ftSignatures: [
          {
            ftSignatureType: 0x14,
            ftSignature: 'MARK456',
            ftSignatureCaption: 'invoiceMark',
            ftSignatureFormat: 2,
          },
        ],
      }),
    });
    global.fetch = fetchMock;

    await svc.sendPending();

    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.cbPayItems[0].ftPayItemCaseData).toEqual({
      aadeSignatureData: aade,
    });
  });

  it('increments retryCount but keeps PENDING below MAX_RETRIES', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r1',
        orderNumber: 'ORD-1',
        sandbox: true,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 10,
        cbReceiptMoment: new Date(),
        retryCount: 3,
      },
    ]);
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Unavailable',
      text: async () => 'down',
    });

    await svc.sendPending();

    const data = prisma.myDataReceipt.update.mock.calls[0][0].data;
    expect(data.retryCount).toBe(4);
    expect(data.status).toBeUndefined(); // stays PENDING
    expect(data.lastError).toContain('503');
  });

  it('moves the receipt to FAILED at MAX_RETRIES', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r1',
        orderNumber: 'ORD-1',
        sandbox: true,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 10,
        cbReceiptMoment: new Date(),
        retryCount: 9, // one more failure reaches 10
      },
    ]);
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Server Error',
      text: async () => 'boom',
    });

    await svc.sendPending();

    const data = prisma.myDataReceipt.update.mock.calls[0][0].data;
    expect(data.retryCount).toBe(10);
    expect(data.status).toBe('FAILED');
  });

  it('treats a response without MARK as a failure, not a success', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r1',
        orderNumber: 'ORD-1',
        sandbox: true,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 10,
        cbReceiptMoment: new Date(),
        retryCount: 0,
      },
    ]);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ftSignatures: [], ftQueueRow: 1 }),
    });

    await svc.sendPending();

    const data = prisma.myDataReceipt.update.mock.calls[0][0].data;
    expect(data.status).toBeUndefined();
    expect(data.lastError).toContain('no MARK');
  });

  it('skips the batch entirely while disabled', async () => {
    const { svc, prisma } = build({ MYDATA_ENABLED: 'false' });
    global.fetch = jest.fn();
    await svc.sendPending();
    expect(prisma.myDataReceipt.findMany).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('does not start a second run while one is in flight', async () => {
    const { svc, prisma } = build();
    let release!: () => void;
    prisma.myDataReceipt.groupBy.mockImplementation(
      () =>
        new Promise((r: (v: unknown) => void) => {
          release = () => r([{ branchId: 'b1' }]);
        }),
    );
    global.fetch = jest.fn();

    const first = svc.sendPending();
    await svc.sendPending(); // second call returns immediately
    expect(prisma.myDataReceipt.groupBy).toHaveBeenCalledTimes(1);

    release();
    await first;
  });
});

describe('MyDataService.getReceiptData', () => {
  it('returns null when the integration is disabled', async () => {
    const { svc, prisma } = build({ MYDATA_ENABLED: 'false' });
    prisma.myDataSettings.findUnique.mockResolvedValue(null);
    // The gate reads the branch's resolved enablement; the receipt lookup
    // may run, but no stored fiscal data is served.
    await expect(svc.getReceiptData('o1')).resolves.toBeNull();
    expect(prisma.myDataReceipt.findFirst).toHaveBeenCalled();
  });

  it('returns null when no submitted receipt exists', async () => {
    const { svc } = build();
    await expect(svc.getReceiptData('o1')).resolves.toBeNull();
  });

  it('maps a stored submitted receipt to print data', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findFirst.mockResolvedValue({
      qrCodeUrl: 'https://qr',
      mark: 'MARK123',
      uid: 'UID',
      authenticationCode: 'AUTH',
      uniqueDocumentIdentifier: 'UDI',
      ftReceiptIdentification: 'ft2BC#685',
      ftQueueRow: 7,
      ftReceiptNumber: 7,
      ftTimestamp: new Date('2026-11-24T10:00:00Z'),
      ftHash: 'hash',
      transmissionFailure: false,
      providerFooter: null,
      sandbox: true,
    });
    const data = await svc.getReceiptData('o1');
    expect(data).toMatchObject({
      mark: 'MARK123',
      uid: 'UID',
      receiptNumber: 7,
      sandbox: true,
    });
    // only a SUBMITTED row is printable — and only the SALE: a refund is a
    // SUBMITTED row of its own on the same order, and printing it would show
    // the guest negative totals instead of what they bought.
    expect(prisma.myDataReceipt.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId: 'o1', status: 'SUBMITTED', documentType: 'SALE' },
      }),
    );
  });

  it('never returns a refund document for reprinting', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findFirst.mockResolvedValue({
      documentType: 'REFUND',
      mark: 'REFUND-MARK',
      uid: '',
      authenticationCode: '',
      uniqueDocumentIdentifier: '',
      ftReceiptIdentification: null,
      ftQueueRow: null,
      ftReceiptNumber: 0,
      ftTimestamp: null,
      ftHash: '',
      transmissionFailure: false,
      providerFooter: null,
      sandbox: true,
    });
    await svc.getReceiptData('o1');

    // The filter is what keeps a refund from being rendered as the bill.
    const where = prisma.myDataReceipt.findFirst.mock.calls[0][0].where;
    expect(where.documentType).toBe('SALE');
  });
});

describe('MyDataService.cancelReceipt', () => {
  it('refuses to cancel when there is no submitted receipt', async () => {
    const { svc } = build();
    await expect(svc.cancelReceipt('o1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('is a no-op when disabled', async () => {
    const { svc, prisma } = build({ MYDATA_ENABLED: 'false' });
    await expect(svc.cancelReceipt('o1')).resolves.toBeUndefined();
    expect(prisma.myDataReceipt.update).not.toHaveBeenCalled();
  });

  it('sends the original MARK as a string, never as a number', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findFirst.mockResolvedValue({
      id: 'r1',
      orderNumber: 'ORD-1',
      mark: '400001234567890', // 15-digit AADE number: exceeds Number's safe range
    });
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ftSignatures: [
          {
            ftSignatureType: 0x14,
            ftSignature: 'CANCEL-MARK',
            ftSignatureCaption: 'invoiceMark',
            ftSignatureFormat: 2,
          },
        ],
      }),
    });
    global.fetch = fetchMock;
    try {
      await svc.cancelReceipt('o1', 'Kunde hat storniert');
      const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
      // A Number would round 400001234567890 to ...890000000 and cancel the
      // wrong receipt, so the value has to survive as an exact string.
      expect(
        sent.ftReceiptCaseData.GR.PreviousReceiptReference.invoiceMark,
      ).toBe('400001234567890');
      expect(sent.cbNote).toBe('Kunde hat storniert');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('marks the receipt CANCELLED with the cancel MARK and audits it', async () => {
    const { svc, prisma, audit } = build();
    prisma.myDataReceipt.findFirst.mockResolvedValue({
      id: 'r1',
      orderNumber: 'ORD-1',
      mark: '400001234567890',
    });
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ftSignatures: [
          {
            ftSignatureType: 0x14,
            ftSignature: 'CANCEL-MARK',
            ftSignatureCaption: 'invoiceMark',
            ftSignatureFormat: 2,
          },
        ],
      }),
    });
    try {
      await svc.cancelReceipt('o1');
    } finally {
      global.fetch = originalFetch;
    }

    expect(prisma.myDataReceipt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'r1', status: 'SUBMITTED' },
        data: expect.objectContaining({
          status: 'CANCELLED',
          cancelMark: 'CANCEL-MARK',
        }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mydata.cancel_receipt',
        entityId: 'r1',
      }),
    );
  });

  it('leaves the receipt untouched when the provider rejects the cancel', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findFirst.mockResolvedValue({
      id: 'r1',
      orderNumber: 'ORD-1',
      mark: '400001234567890',
    });
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      text: async () => 'nope',
    });
    try {
      await expect(svc.cancelReceipt('o1')).rejects.toThrow('400');
    } finally {
      global.fetch = originalFetch;
    }
    // A failed cancel must not look cancelled in the database (no CAS write).
    expect(prisma.myDataReceipt.updateMany).not.toHaveBeenCalled();
  });

  it('is a no-op when another caller already cancelled concurrently', async () => {
    const { svc, prisma, audit } = build();
    prisma.myDataReceipt.findFirst.mockResolvedValue({
      id: 'r1',
      orderNumber: 'ORD-1',
      mark: '400001234567890',
    });
    prisma.myDataReceipt.updateMany.mockResolvedValue({ count: 0 });
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ftSignatures: [] }),
    });
    try {
      // The provider already dedupes per x-operation-id; a lost response
      // replay arrives here with the row already CANCELLED — no double
      // booking, no second audit row.
      await expect(svc.cancelReceipt('o1')).resolves.toBeUndefined();
    } finally {
      global.fetch = originalFetch;
    }
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('MyDataService — BigInt transport', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  const pending = {
    id: 'r1',
    orderNumber: 'ORD-1',
    receiptCase: RECEIPT_CASE_POS_RECEIPT,
    amounts: '[]',
    chargeItems: JSON.stringify([
      {
        ftChargeLine: 1,
        ftChargeText: 'Souvlaki',
        ftChargeAmount: 100,
        // stored as a decimal string, as recordPaidOrder writes it
        ftChargeItemCase: (CHARGE_ITEM_BASE | VAT_NORMAL).toString(),
        // The submit path rebuilds the case from the real rate, so the fixture
        // has to carry it; without VATRate the rate would be read from the
        // order (mocked as empty) and the line would fall to the zero code.
        VATRate: 24,
      },
    ]),
    payItems: JSON.stringify([
      {
        ftPayLine: 1,
        ftPayText: 'CASH',
        ftPayAmount: 100,
        ftPayItemCase: PAY_CASH.toString(),
      },
    ]),
    tableArea: null,
    totalAmount: 100,
    cbReceiptMoment: new Date('2026-11-24T10:00:00Z'),
    // Stamped for the sandbox env this suite builds by default; sendPending
    // now compares this stored flag against the branch's current environment.
    sandbox: true,
    retryCount: 0,
  };

  it('sends Int64 case values as exact decimal strings, not lossy numbers', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([pending]);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ftSignatures: [
          {
            ftSignatureType: 0x14,
            ftSignature: 'MARK123',
            ftSignatureCaption: 'invoiceMark',
            ftSignatureFormat: 2,
          },
        ],
        ftReceiptIdentification: 'ft2BC#1',
        ftQueueRow: 1,
        ftReceiptMoment: '2026-11-24T10:00:01Z',
      }),
    });
    global.fetch = fetchMock;

    await svc.sendPending();

    // Int64 case values must travel as unquoted JSON numbers with all digits
    // intact — fiskaltrust v2 deserializes them as System.Int64 and rejects
    // quoted strings. Check the raw body text, because JSON.parse itself
    // would already collapse precision beyond 2^53.
    const rawBody: string = fetchMock.mock.calls[0][1].body;
    // The submit path rebuilds the charge case from the stored VATRate (24%),
    // so the line goes out as the Normal rate code while keeping every digit of
    // the Int64 intact.
    const expectedCase = (CHARGE_ITEM_BASE | VAT_NORMAL).toString();
    const expectedReceiptCase = RECEIPT_CASE_POS_RECEIPT.toString();
    expect(rawBody).toContain(`"ftChargeItemCase":${expectedCase}`);
    expect(rawBody).toContain(`"ftReceiptCase":${expectedReceiptCase}`);
    expect(rawBody).toContain(`"ftPayItemCase":${PAY_CASH.toString()}`);
    // No quoted occurrences of the case values anywhere in the body.
    expect(rawBody).not.toContain(`"ftChargeItemCase":"${expectedCase}"`);
    // ...and provably NOT what a Number would have produced. These Int64 values
    // exceed 2^53, so Number() silently changes the last digits and the
    // provider would receive a different tax/service case than intended.
    expect(Number(expectedCase).toString()).not.toBe(expectedCase);
  });

  it('reuses the stored checkout moment so the timestamp does not drift on retry', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([pending]);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ftSignatures: [
          {
            ftSignatureType: 0x14,
            ftSignature: 'M',
            ftSignatureCaption: 'invoiceMark',
            ftSignatureFormat: 2,
          },
        ],
        ftReceiptIdentification: 'ft2BC#1',
        ftQueueRow: 1,
        ftReceiptMoment: '2026-11-24T10:00:00Z',
      }),
    });
    global.fetch = fetchMock;

    await svc.sendPending();

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.cbReceiptMoment).toBe('2026-11-24T10:00:00.000Z');
    expect(body.cbReceiptReference).toBe('ORD-1');
    expect(body.ftCashBoxID).toBe('EL123456789');
  });
});

// Web-UI settings (GET/PUT /v1/mydata/settings, POST /v1/mydata/test).
// The security-relevant pins:
//   - the access token is stored AES-256-GCM encrypted, never as plaintext,
//   - GET never returns the token, only hasToken plus a masked hint,
//   - a new PUT token REPLACES the stored one,
//   - every save writes an audit log entry (no token material in it),
//   - with no DB row everything falls back to the env config unchanged.
describe('MyDataService — settings (GET/PUT, test connection)', () => {
  const SETTINGS_ROW = {
    id: 's1',
    branchId: 'b1',
    enabled: true,
    cashboxId: 'cb-1234-5678',
    accessTokenEncrypted: null as Uint8Array | null,
    accessTokenHint: null as string | null,
    providerUrl: PROD_URL,
    queueId: 'q-1234',
    vatNumber: 'EL999999999',
    updatedAt: new Date(),
  };

  function buildSettings(row: typeof SETTINGS_ROW | null) {
    const prisma = {
      branch: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'b1', restaurantId: 'r1' }),
      },
      myDataSettings: {
        findUnique: jest.fn().mockResolvedValue(row),
        upsert: jest.fn().mockResolvedValue({ ...row }),
      },
    } as any;
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const svc = new MyDataService(prisma, config() as never, audit as never);
    return { svc, prisma, audit };
  }

  it('returns hasToken + masked hint but never the token value', async () => {
    const { svc, prisma } = buildSettings({
      ...SETTINGS_ROW,
    });
    // Encrypt a real token so GET exercises the read path without storing it.
    prisma.myDataSettings.findUnique.mockResolvedValue({
      ...SETTINGS_ROW,
      accessTokenEncrypted: (
        svc as never as {
          sealToken: (t: string) => Uint8Array;
        }
      ).sealToken('secret-token-abcd4321'),
      accessTokenHint: '...4321',
    });

    const view = await svc.getSettings('r1', 'b1');
    expect(view.enabled).toBe(true);
    expect(view.cashboxId).toBe('cb-1234-5678');
    expect(view.hasToken).toBe(true);
    expect(view.tokenHint).toBe('...4321');
    expect(view.providerUrl).toBe(PROD_URL);
    expect(view.effectiveProviderUrl).toBe(PROD_URL);
    expect(view.sandbox).toBe(false);
    // The never-round-trip pin: no token material anywhere in the response.
    for (const value of Object.values(view)) {
      expect(String(value)).not.toContain('secret-token');
    }
  });

  it('falls back to env values when no DB row exists', async () => {
    const { svc } = buildSettings(null);
    const view = await svc.getSettings('r1', 'b1');
    expect(view.enabled).toBe(false);
    expect(view.cashboxId).toBeNull();
    expect(view.hasToken).toBe(false);
    expect(view.tokenHint).toBeNull();
    // effective provider URL still resolves from env (sandbox here).
    expect(view.effectiveProviderUrl).toBe(SANDBOX_URL);
    expect(view.sandbox).toBe(true);
  });

  it('stores the token encrypted (never plaintext) and audits the save', async () => {
    const { svc, prisma, audit } = buildSettings(SETTINGS_ROW);
    await svc.saveSettings('r1', 'user-1', 'b1', {
      enabled: true,
      cashboxId: 'cb-new',
      accessToken: 'brand-new-secret',
      providerUrl: PROD_URL,
      queueId: 'q-new',
      vatNumber: 'EL999999999',
    });

    expect(prisma.myDataSettings.upsert).toHaveBeenCalledTimes(1);
    const args = prisma.myDataSettings.upsert.mock.calls[0][0];
    expect(args.where).toEqual({ branchId: 'b1' });
    for (const data of [args.create, args.update]) {
      expect(data.cashboxId).toBe('cb-new');
      // Encrypted: the plaintext must not appear anywhere in the stored value.
      const stored = Buffer.from(data.accessTokenEncrypted).toString('utf8');
      expect(stored).not.toContain('brand-new-secret');
      // Same AES-256-GCM shape the Verifactu certificate uses: 12-byte IV +
      // 16-byte tag + ciphertext.
      expect(data.accessTokenEncrypted.length).toBeGreaterThan(28);
      expect(stored.slice(12, 28)).not.toContain('brand-new');
      expect(data.accessTokenHint).toBe('...cret');
    }

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        action: 'mydata.settings_changed',
        entity: 'Branch',
        entityId: 'b1',
      }),
    );
    // No token material in the audit metadata.
    expect(JSON.stringify(audit.record.mock.calls[0][0])).not.toContain(
      'brand-new-secret',
    );
    // The token also survives a round-trip through the decrypt path.
    const sealed = prisma.myDataSettings.upsert.mock.calls[0][0].update
      .accessTokenEncrypted as Uint8Array;
    const opened = (
      svc as never as { openToken: (b: Uint8Array) => string }
    ).openToken(sealed);
    expect(opened).toBe('brand-new-secret');
  });

  it('keeps stored tokens readable when JWT_SECRET rotates (dedicated key)', async () => {
    // The finding: fiscal ciphertext was keyed off JWT_SECRET when MYDATA_KEY
    // was unset, so a JWT rotation made every stored token undecryptable.
    // With a dedicated key (file here) the ciphertext must survive.
    const dir = mkdtempSync(join(tmpdir(), 'mydata-key-'));
    const keyFile = join(dir, 'mydata.key');
    writeFileSync(keyFile, 'dedicated-mydata-key-32-chars-long\n');

    const envFor = (jwt: string) =>
      ({
        get: (k: string) =>
          ({
            MYDATA_KEY_FILE: keyFile,
            JWT_SECRET: jwt,
            MYDATA_ENABLED: 'true',
            MYDATA_PROVIDER_URL: SANDBOX_URL,
            MYDATA_API_KEY: 'test-api-key',
            MYDATA_VAT_NUMBER: 'EL123456789',
          })[k],
        getOrThrow: (k: string) => {
          throw new Error(`missing ${k}`);
        },
      }) as never;

    const prisma = {
      myDataSettings: { findUnique: jest.fn().mockResolvedValue(null) },
    } as never;
    const audit = { record: jest.fn() } as never;

    const before = new MyDataService(
      prisma,
      envFor('jwt-secret-before'),
      audit,
    );
    const sealed = (
      before as never as { sealToken: (t: string) => Uint8Array }
    ).sealToken('stored-access-token');

    // New process, same dedicated key, DIFFERENT JWT_SECRET.
    const after = new MyDataService(
      prisma,
      envFor('jwt-secret-after-rotation'),
      audit,
    );
    const opened = (
      after as never as { openToken: (b: Uint8Array) => string }
    ).openToken(sealed);
    expect(opened).toBe('stored-access-token');
  });

  it('rejects a save without a token or with a non-https provider URL', async () => {
    const { svc, prisma } = buildSettings(SETTINGS_ROW);
    await expect(
      svc.saveSettings('r1', 'u', 'b1', {
        enabled: true,
        cashboxId: 'cb',
        accessToken: '  ',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.saveSettings('r1', 'u', 'b1', {
        enabled: true,
        cashboxId: 'cb',
        accessToken: 'tok',
        providerUrl: 'http://insecure.example',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.myDataSettings.upsert).not.toHaveBeenCalled();
  });

  it('refuses a provider URL outside the host allowlist (token exfil path)', async () => {
    const { svc, prisma } = buildSettings(SETTINGS_ROW);
    await expect(
      svc.saveSettings('r1', 'u', 'b1', {
        enabled: true,
        cashboxId: 'cb',
        accessToken: 'tok',
        providerUrl: 'https://attacker.example.com',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.myDataSettings.upsert).not.toHaveBeenCalled();

    // URL-embedded credentials are refused too, they would end up in logs.
    await expect(
      svc.saveSettings('r1', 'u', 'b1', {
        enabled: true,
        cashboxId: 'cb',
        accessToken: 'tok',
        providerUrl: 'https://user:pw@pos-api.fiskaltrust.cloud',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts an operator-allowlisted host from MYDATA_ALLOWED_PROVIDER_HOSTS', async () => {
    const prisma = {
      branch: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'b1', restaurantId: 'r1' }),
      },
      myDataSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ ...SETTINGS_ROW }),
      },
    } as any;
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const svc = new MyDataService(
      prisma,
      config({
        MYDATA_ALLOWED_PROVIDER_HOSTS: 'middleware.customer.lan,*.corp.example',
      }) as never,
      audit as never,
    );
    await expect(
      svc.saveSettings('r1', 'u', 'b1', {
        enabled: true,
        cashboxId: 'cb',
        accessToken: 'tok',
        providerUrl: 'https://pos.corp.example',
      }),
    ).resolves.toBeDefined();
  });

  it('never sends the stored token to a DB provider URL that fails the allowlist', async () => {
    // A row written before the allowlist existed (or edited by hand).
    const { svc } = buildSettings({
      ...SETTINGS_ROW,
      providerUrl: 'https://evil.example.com',
    });
    const originalFetch = global.fetch;
    const fetchMock = jest
      .fn()
      .mockResolvedValue({ status: 200, ok: true, text: async () => '{}' });
    global.fetch = fetchMock;
    try {
      await svc.testConnection('r1', 'b1');
      // The probe must go to the env URL, never the rejected DB host.
      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(urls.every((u) => !u.includes('evil.example.com'))).toBe(true);
      expect(urls[0]).toBe(`${SANDBOX_URL}/v2/echo`);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('testConnection uses the DB config and reports reachability', async () => {
    const { svc } = buildSettings({ ...SETTINGS_ROW });
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({ status: 200 });
    global.fetch = fetchMock;
    try {
      const result = await svc.testConnection('r1', 'b1');
      expect(result).toMatchObject({
        reachable: true,
        sandbox: false,
        usingDbSettings: true,
      });
      // Echo probe: POST /v2/echo on the DB-configured provider URL with the
      // cashbox id in the header. No receipt payload travels.
      expect(fetchMock.mock.calls[0][0]).toBe(`${PROD_URL}/v2/echo`);
      expect(fetchMock.mock.calls[0][1].method).toBe('POST');
      expect(fetchMock.mock.calls[0][1].headers['x-cashbox-id']).toBe(
        'cb-1234-5678',
      );
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({});
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('testConnection keeps working when DB decryption fails (env fallback)', async () => {
    const { svc } = buildSettings({
      ...SETTINGS_ROW,
      accessTokenEncrypted: new Uint8Array([1, 2, 3]),
    });
    const result = await svc.testConnection('r1', 'b1');
    expect(result.reachable).toBe(false);
    expect(result.usingDbSettings).toBe(true);
  });

  it('resolveConfig prefers DB values and falls back to env per field', async () => {
    const { svc } = buildSettings(SETTINGS_ROW);
    const resolve = (
      svc as never as {
        resolveConfig: (b?: string) => Promise<unknown>;
      }
    ).resolveConfig.bind(svc) as (b?: string) => Promise<{
      providerUrl: string;
      cashboxId: string;
      accessToken?: string;
      queueId?: string;
      vatNumber: string;
      s: unknown;
    }>;

    const withRow = await resolve('b1');
    expect(withRow.providerUrl).toBe(PROD_URL); // DB wins over env sandbox
    expect(withRow.cashboxId).toBe('cb-1234-5678');
    expect(withRow.queueId).toBe('q-1234');
    expect(withRow.vatNumber).toBe('EL999999999');
    // Env token fallback still fills in when the row carries no token.
    expect(withRow.accessToken).toBe('test-api-key');

    const withoutRow = await resolve(undefined);
    expect(withoutRow.providerUrl).toBe(SANDBOX_URL);
    expect(withoutRow.cashboxId).toBe('EL123456789'); // legacy VAT fallback
    expect(withoutRow.accessToken).toBe('test-api-key');
  });

  it('tokenHint masks short and long tokens without revealing them', () => {
    expect(MyDataService.tokenHint('abcd4321')).toBe('...4321');
    expect(MyDataService.tokenHint('short')).toBe('...rt');
    expect(MyDataService.tokenHint('x')).not.toBe('x');
  });
});

describe('MyDataService.stats', () => {
  it('counts each status within the branch', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.count
      .mockResolvedValueOnce(10) // total
      .mockResolvedValueOnce(6) // submitted
      .mockResolvedValueOnce(2) // pending
      .mockResolvedValueOnce(1) // failed
      .mockResolvedValueOnce(1); // cancelled

    await expect(svc.stats('r1', 'b1')).resolves.toEqual({
      total: 10,
      submitted: 6,
      pending: 2,
      failed: 1,
      cancelled: 1,
    });
    // the branch is resolved through the caller's restaurant, not trusted
    expect(prisma.branch.findMany).toHaveBeenCalledWith({
      where: { restaurantId: 'r1', id: 'b1' },
      select: { id: true },
    });
    // every count is scoped to that branch
    for (const call of prisma.myDataReceipt.count.mock.calls) {
      expect(call[0].where.branchId).toEqual({ in: ['b1'] });
    }
  });

  it('counts only the caller restaurant branches when no branch is given', async () => {
    const { svc, prisma } = build();
    prisma.branch.findMany.mockResolvedValue([{ id: 'b1' }, { id: 'b2' }]);
    prisma.myDataReceipt.count.mockResolvedValue(0);

    await svc.stats('r1');

    expect(prisma.branch.findMany).toHaveBeenCalledWith({
      where: { restaurantId: 'r1' },
      select: { id: true },
    });
    // tenant boundary: the branch list, never an empty filter
    expect(prisma.myDataReceipt.count.mock.calls[0][0].where).toEqual({
      branchId: { in: ['b1', 'b2'] },
    });
  });

  it('never widens to all rows when the restaurant has no branches', async () => {
    const { svc, prisma } = build();
    prisma.branch.findMany.mockResolvedValue([]);
    prisma.myDataReceipt.count.mockResolvedValue(0);

    await svc.stats('r1');

    expect(prisma.myDataReceipt.count.mock.calls[0][0].where).toEqual({
      branchId: { in: [] },
    });
  });
});

describe('MyDataService.recordRefund', () => {
  // IsReturn/IsRefund at receipt level sits at gggg 0x0100 (bits 16-19).
  const RECEIPT_CASE_REFUND =
    COUNTRY_GR | 0x0000200000000000n | (0x0100n << 16n) | 0x0001n;
  // ITEM_RETURN_FLAG (item-level IsReturn/IsRefund) is declared at module scope.

  const refundOrder = {
    id: 'o1',
    orderNumber: 'ORD-1001',
    branchId: 'b1',
    totalAmount: 124,
    items: [
      {
        id: 'i1',
        nameSnapshot: 'Souvlaki',
        lineTotal: 100,
        quantity: 1,
        taxRateSnapshot: 24,
      },
      {
        id: 'i2',
        nameSnapshot: 'Water',
        lineTotal: 24,
        quantity: 1,
        taxRateSnapshot: 0,
      },
    ],
  };

  const saleReceipt = {
    id: 'sale-1',
    orderNumber: 'ORD-1001',
    mark: '400001234567890',
  };

  function refundTx(sale: unknown = saleReceipt) {
    const create = jest.fn().mockResolvedValue({});
    const findFirst = jest
      .fn()
      // first call: has this refund already been fiscalised?
      .mockResolvedValueOnce(null)
      // second call: the sale receipt being reversed
      .mockResolvedValueOnce(sale);
    return {
      tx: {
        order: { findUniqueOrThrow: jest.fn().mockResolvedValue(refundOrder) },
        myDataReceipt: { create, findFirst },
      } as never,
      create,
      findFirst,
    };
  }

  it('writes a REFUND document with IsReturn/IsRefund and inverted lines', async () => {
    const { svc } = build();
    const { tx, create } = refundTx();
    await svc.recordRefund(tx, 'o1', 'r1', 124, 'CASH');

    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;

    expect(data.documentType).toBe('REFUND');
    expect(data.refundId).toBe('r1');
    expect(data.originalReceiptId).toBe('sale-1');
    expect(data.status).toBe('PENDING');
    // Full refund carries the receipt-level flag.
    expect(data.receiptCase).toBe(RECEIPT_CASE_REFUND);

    const items = JSON.parse(data.chargeItems);
    expect(items.map((ci: { Amount: number }) => ci.Amount)).toEqual([
      -100, -24,
    ]);
    // Every returned line carries the item flag; that is what makes it a return.
    for (const ci of items) {
      expect(BigInt(ci.ftChargeItemCase) & ITEM_RETURN_FLAG).toBe(
        ITEM_RETURN_FLAG,
      );
    }

    // money out is a pay item, also flagged as a return (it was collected once)
    const pays = JSON.parse(data.payItems);
    expect(pays).toHaveLength(1);
    expect(pays[0].Amount).toBe(-124);
    expect(BigInt(pays[0].ftPayItemCase) & ITEM_RETURN_FLAG).toBe(
      ITEM_RETURN_FLAG,
    );
  });

  it('keeps the sale receipt type and only returns the units handed back', async () => {
    const { svc } = build();
    const { tx, create } = refundTx();
    await svc.recordRefund(tx, 'o1', 'r2', 100, 'CASH', [
      { orderItemId: 'i1', quantity: 1 },
    ]);

    const data = create.mock.calls[0][0].data;
    // A partial refund leaves the receipt-level flag off and relies on the
    // item flags (GR docs, Table 3).
    expect(data.receiptCase).toBe(RECEIPT_CASE_POS_RECEIPT);

    const items = JSON.parse(data.chargeItems);
    expect(items).toHaveLength(1);
    expect(items[0].Description).toBe('Souvlaki');
    expect(items[0].Amount).toBe(-100);
  });

  it('leaves a visible FAILED row when the sale was never fiscalised', async () => {
    const { svc } = build();
    const { tx, create } = refundTx(null);
    (tx as { order: Record<string, unknown> }).order.findUniqueOrThrow = jest
      .fn()
      .mockResolvedValue({
        branchId: 'b1',
        orderNumber: 'ORD-1001',
      });
    await svc.recordRefund(tx, 'o1', 'r3', 124, 'CASH');

    // BSI-BUGHUNT-2026-12-17 F1: with the integration enabled, money may not
    // leave in silence — the failed refund lands as a FAILED row an operator
    // can revisit, not only a log line.
    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data.status).toBe('FAILED');
    expect(data.documentType).toBe('REFUND');
    expect(data.refundId).toBe('r3');
    expect(data.totalAmount).toBe(124);
  });

  it('is idempotent: a replayed refund writes no second document', async () => {
    const { svc } = build();
    const create = jest.fn().mockResolvedValue({});
    const findFirst = jest.fn().mockResolvedValueOnce({ id: 'already' });
    const tx = {
      order: { findUniqueOrThrow: jest.fn() },
      myDataReceipt: { create, findFirst },
    } as never;

    await svc.recordRefund(tx, 'o1', 'r1', 124, 'CASH');
    expect(create).not.toHaveBeenCalled();
  });
});

describe('MyDataService.recordCashMovement', () => {
  // Payment transfer per docs.fiskaltrust.cloud cash-drawer-movements:
  // ftReceiptCase 0002, one charge item of type A "Cash transfer"
  // (0x...00A8, not taxable, VATRate 0) plus one cash pay item of the same
  // signed amount. Positive = into the drawer, negative = out.
  const RECEIPT_CASE_PAYMENT_TRANSFER = COUNTRY_GR | 0x0000200000000002n;
  const CHARGE_ITEM_CASE_CASH_TRANSFER = COUNTRY_GR | 0x00002000000000a8n;

  it('writes a PENDING payment-transfer receipt with balanced items', async () => {
    const { svc } = build();
    const { tx, create } = txWith({});

    await svc.recordCashMovement(
      tx,
      'b1',
      'cm1',
      'IN',
      50,
      'float top-up',
      new Date('2026-12-04T10:00:00Z'),
    );

    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data.status).toBe('PENDING');
    expect(data.sandbox).toBe(true);
    expect(data.documentType).toBe('CASH_MOVEMENT');
    expect(data.cashMovementId).toBe('cm1');
    expect(data.receiptCase).toBe(RECEIPT_CASE_PAYMENT_TRANSFER);

    const items = JSON.parse(data.chargeItems);
    expect(items).toHaveLength(1);
    expect(items[0].Amount).toBe(50);
    expect(items[0].VATRate).toBe(0);
    expect(BigInt(items[0].ftChargeItemCase)).toBe(
      CHARGE_ITEM_CASE_CASH_TRANSFER,
    );

    const pays = JSON.parse(data.payItems);
    expect(pays).toHaveLength(1);
    expect(pays[0].Amount).toBe(50); // same sign and amount as the charge item
    expect(BigInt(pays[0].ftPayItemCase)).toBe(PAY_CASH);
  });

  it('signs an OUT movement negative but keeps the receipt balanced', async () => {
    const { svc } = build();
    const { tx, create } = txWith({});

    await svc.recordCashMovement(
      tx,
      'b1',
      'cm2',
      'OUT',
      30,
      'cash to safe',
      new Date('2026-12-04T11:00:00Z'),
    );

    const data = create.mock.calls[0][0].data;
    const items = JSON.parse(data.chargeItems);
    const pays = JSON.parse(data.payItems);
    expect(items[0].Amount).toBe(-30);
    expect(pays[0].Amount).toBe(-30);
    expect(data.totalAmount).toBe(-30);
  });

  it('is idempotent: a replayed movement writes no second receipt', async () => {
    const { svc } = build();
    const create = jest.fn().mockResolvedValue({});
    const findFirst = jest.fn().mockResolvedValueOnce({ id: 'already' });
    const tx = { myDataReceipt: { create, findFirst } } as never;

    await svc.recordCashMovement(
      tx,
      'b1',
      'cm1',
      'IN',
      50,
      'float top-up',
      new Date('2026-12-04T10:00:00Z'),
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('writes nothing while the integration is disabled', async () => {
    const { svc } = build({ MYDATA_ENABLED: 'false' });
    const { tx, create } = txWith({});

    await svc.recordCashMovement(
      tx,
      'b1',
      'cm1',
      'IN',
      50,
      'float top-up',
      new Date('2026-12-04T10:00:00Z'),
    );
    expect(create).not.toHaveBeenCalled();
  });
});

// The daily closing is a fiskaltrust DailyOperations receipt (ftReceiptCase
// ...2011). Greece accepts it as a no-op — no myDATA document, no MARK — but the
// Middleware still journals and chains it, and fiskaltrust expects the POS to
// send one for every business day. These tests pin that contract.
describe('MyDataService fiscal daily closing', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  const RECEIPT_CASE_DAILY_CLOSING = COUNTRY_GR | 0x0000200000002011n;

  it('queues a CLOSING receipt inside the closing transaction', async () => {
    const { svc } = build();
    const { tx, create } = txWith({});

    await svc.recordDailyClosing(tx, 'b1', 'cc1', '2026-12-04');

    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data;
    expect(data.documentType).toBe('CLOSING');
    expect(data.cashClosingId).toBe('cc1');
    expect(data.receiptCase).toBe(RECEIPT_CASE_DAILY_CLOSING);
    expect(data.status).toBe('PENDING');
    expect(data.sandbox).toBe(true);
    // A closing sells nothing: charge and pay blocks are empty arrays.
    expect(data.chargeItems).toBe('[]');
    expect(data.payItems).toBe('[]');
    expect(data.totalAmount).toBe(0);
    expect(data.closingDate.toISOString()).toBe('2026-12-04T00:00:00.000Z');
  });

  it('is idempotent per cash closing — a second call queues nothing', async () => {
    const { svc } = build();
    const create = jest.fn().mockResolvedValue({});
    const findFirst = jest.fn().mockResolvedValueOnce({ id: 'already' });
    const tx = { myDataReceipt: { create, findFirst } } as never;

    await svc.recordDailyClosing(tx, 'b1', 'cc1', '2026-12-04');
    expect(create).not.toHaveBeenCalled();
  });

  it('treats a MARK-less closing response as success, not a failure', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r-close',
        orderId: 'CLOSING-cc1',
        orderNumber: 'CLOSE-2026-12-04',
        sandbox: true,
        receiptCase: RECEIPT_CASE_DAILY_CLOSING,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 0,
        cbReceiptMoment: new Date('2026-12-04T23:59:59Z'),
        documentType: 'CLOSING',
        retryCount: 0,
      },
    ]);
    // A closing response carries no invoiceMark signature — only the journal.
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify({
          ftSignatures: [],
          ftReceiptIdentification: 'ft2BC#42',
          ftQueueRow: 42,
          ftReceiptMoment: '2026-12-04T23:59:59Z',
          ftState: '5211964425855070208',
        }),
    });

    await svc.sendPending();

    expect(prisma.myDataReceipt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'r-close' },
        data: expect.objectContaining({
          status: 'SUBMITTED',
          ftReceiptIdentification: 'ft2BC#42',
          ftQueueRow: 42,
          mark: '',
        }),
      }),
    );
  });

  it('still fails a sale receipt that comes back without a MARK', async () => {
    const { svc, prisma } = build();
    prisma.myDataReceipt.findMany.mockResolvedValue([
      {
        id: 'r-sale',
        orderNumber: 'ORD-9',
        sandbox: true,
        receiptCase: RECEIPT_CASE_POS_RECEIPT,
        amounts: '[]',
        chargeItems: '[]',
        payItems: '[]',
        tableArea: null,
        totalAmount: 10,
        cbReceiptMoment: new Date('2026-12-04T10:00:00Z'),
        documentType: 'SALE',
        retryCount: 0,
      },
    ]);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ ftSignatures: [], ftQueueRow: null }),
    });

    await svc.sendPending();

    expect(prisma.myDataReceipt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'r-sale' },
        data: expect.objectContaining({ retryCount: 1 }),
      }),
    );
    expect(
      prisma.myDataReceipt.update.mock.calls[0][0].data.status,
    ).toBeUndefined();
  });

  it('the automatic backstop stays off unless explicitly enabled', async () => {
    const { svc, prisma } = build();
    await svc.sendDueDailyClosings();
    // Without MYDATA_AUTO_DAILY_CLOSING=true the branch scan must not run.
    expect(prisma.branch.findMany).not.toHaveBeenCalled();
  });

  it('the automatic backstop skips a branch that already has a closing', async () => {
    // 10:00 Europe/Athens — past the 03:00 cutoff, so the branch is processed.
    jest.useFakeTimers({ now: new Date('2026-12-05T08:00:00Z') });
    const prisma: any = {
      branch: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'b1', restaurant: { timezone: 'Europe/Athens' } },
          ]),
      },
      myDataReceipt: {
        findFirst: jest.fn().mockResolvedValue({ id: 'exists' }),
        count: jest.fn().mockResolvedValue(3),
        create: jest.fn(),
      },
    };
    const svc = new MyDataService(
      prisma,
      config({ MYDATA_AUTO_DAILY_CLOSING: 'true' }) as never,
      { record: jest.fn() } as never,
    );

    try {
      await svc.sendDueDailyClosings();
      expect(prisma.myDataReceipt.create).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stamps the auto closing from the branch-resolved config, not the env URL', async () => {
    // Regression: the stamp used envConfig().providerUrl directly, so a branch
    // configured via MyDataSettings (production URL) while the env pointed at
    // the sandbox got sandbox=true — sendPending filters on the branch-resolved
    // flag and skipped the obligatory closing on every run forever.
    // 10:00 Europe/Athens — past the 03:00 cutoff.
    jest.useFakeTimers({ now: new Date('2026-12-05T08:00:00Z') });
    const prisma: any = {
      branch: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'b1', restaurant: { timezone: 'Europe/Athens' } },
          ]),
      },
      myDataSettings: {
        // DB row wins per resolveConfig: production provider URL.
        findUnique: jest.fn().mockResolvedValue({
          branchId: 'b1',
          providerUrl: PROD_URL,
        }),
      },
      myDataReceipt: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(3),
        create: jest.fn(),
      },
    };
    // env still points at the sandbox — this must no longer decide the stamp.
    const svc = new MyDataService(
      prisma,
      config({ MYDATA_AUTO_DAILY_CLOSING: 'true' }) as never,
      { record: jest.fn() } as never,
    );

    try {
      await svc.sendDueDailyClosings();
      expect(prisma.myDataReceipt.create).toHaveBeenCalledTimes(1);
      expect(prisma.myDataReceipt.create.mock.calls[0][0].data.sandbox).toBe(
        false,
      );
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('MyDataService — regression: fiscal blockers (2026-12)', () => {
  // Tip charge item case (S=3, V=8 Not Taxable, GR reference table 2/1) is
  // asserted bitwise from the service response in the tip-balance test below.
  const RECEIPT_CASE_DAILY_CLOSING = COUNTRY_GR | 0x0000200000002011n;
  const RECEIPT_CASE_MONTHLY_CLOSING = COUNTRY_GR | 0x0000200000002012n;
  const RECEIPT_CASE_YEARLY_CLOSING = COUNTRY_GR | 0x0000200000002013n;

  it('tip sale balances: Tip/Delivery charge lines close the charge-pay gap', async () => {
    // totalDue 139 = items 124 + tip 10 + delivery 5; the pay side comes from
    // order.payments (139). Without the extra charge lines the receipt ships
    // chargeSum 124 vs paySum 139 and fiskaltrust rejects it on every retry.
    const { svc } = build();
    const { tx, create } = txWith({
      ...order,
      totalAmount: 139,
      tipAmount: 10,
      deliveryFee: 5,
      payments: [{ method: 'CASH', amount: 139 }],
    });
    await svc.recordPaidOrder(tx, 'o1');

    const data = create.mock.calls[0][0].data;
    const charges = JSON.parse(data.chargeItems);
    const pays = JSON.parse(data.payItems);
    const chargeSum = charges.reduce(
      (s: number, ci: { Amount: number }) => s + ci.Amount,
      0,
    );
    const paySum = pays.reduce(
      (s: number, pi: { Amount: number }) => s + pi.Amount,
      0,
    );
    expect(chargeSum).toBe(paySum);

    const tip = charges.find(
      (ci: { Description: string }) => ci.Description === 'Tip',
    );
    expect(tip).toBeDefined();
    expect(tip.Amount).toBe(10);
    // S nibble 3 (Tip), V nibble 8 (Not Taxable) — employee money, not turnover.
    const tipCase = BigInt(tip.ftChargeItemCase);
    expect((tipCase >> 4n) & 0xfn).toBe(3n);
    expect(tipCase & 0xfn).toBe(8n);
    expect(tip.VATRate).toBe(0);

    const delivery = charges.find(
      (ci: { Description: string }) => ci.Description === 'Delivery',
    );
    expect(delivery.Amount).toBe(5);
    expect((BigInt(delivery.ftChargeItemCase) >> 4n) & 0xfn).toBe(1n); // goods
    expect(BigInt(delivery.ftChargeItemCase) & 0xfn).toBe(3n); // 24%
  });

  it('refunded discounted bill mirrors the sale: discount lines positive, charge == pay == money returned', async () => {
    // Sale: items 124 gross, discount 24 (19.35 + 4.65), net paid 100.
    // The refund must invert that structure: items -124, discounts +24,
    // summing to -100 — the money actually handed back.
    const { svc } = build();
    const create = jest.fn().mockResolvedValue({});
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce(null) // idempotency check
      .mockResolvedValueOnce({
        // Inline copy: the block-scoped `saleReceipt` fixture above is not
        // visible at file scope.
        id: 'sale-1',
        orderNumber: 'ORD-1001',
        mark: '400001234567890',
      }); // the sale being reversed
    const tx = {
      order: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          // Inline copy: the block-scoped `refundOrder` fixture above is not
          // visible at file scope.
          id: 'o1',
          orderNumber: 'ORD-1001',
          branchId: 'b1',
          totalAmount: 124,
          items: [
            {
              id: 'i1',
              nameSnapshot: 'Souvlaki',
              lineTotal: 100,
              quantity: 1,
              taxRateSnapshot: 24,
            },
            {
              id: 'i2',
              nameSnapshot: 'Water',
              lineTotal: 24,
              quantity: 1,
              taxRateSnapshot: 0,
            },
          ],
          discountAmount: 24,
          loyaltyDiscountAmount: 0,
        }),
      },
      myDataReceipt: { create, findFirst },
    } as never;

    await svc.recordRefund(tx, 'o1', 'r-disc', 100, 'CASH');

    const data = create.mock.calls[0][0].data;
    const charges = JSON.parse(data.chargeItems);
    const chargeSum = charges.reduce(
      (s: number, ci: { Amount: number }) => s + ci.Amount,
      0,
    );

    const items = charges.filter(
      (ci: { Description: string }) => ci.Description !== 'Discount',
    );
    expect(items.map((ci: { Amount: number }) => ci.Amount)).toEqual([
      -100, -24,
    ]);
    const discounts = charges.filter(
      (ci: { Description: string }) => ci.Description === 'Discount',
    );
    // Mirrored discount lines are POSITIVE (IsReturn inverts the flag's sign
    // convention) and sum back to the full 24 across their VAT rates.
    const discountSum = discounts.reduce(
      (s: number, ci: { Amount: number }) => s + ci.Amount,
      0,
    );
    expect(discountSum).toBeCloseTo(24, 2);
    const DISCOUNT_FLAG = 0x0000000000040000n;
    for (const d of discounts) {
      expect(BigInt(d.ftChargeItemCase) & DISCOUNT_FLAG).toBe(DISCOUNT_FLAG);
    }

    // The whole point: the fiscal document totals exactly the refunded money,
    // not the pre-fix gross -104 netted by a second -24.
    expect(chargeSum).toBeCloseTo(-100, 2);
    const pays = JSON.parse(data.payItems);
    expect(pays[0].Amount).toBeCloseTo(chargeSum, 2);
    // VAT buckets carry the reversed discount on its own rate.
    const buckets = JSON.parse(data.amounts) as {
      ftAmount: number;
      ftTaxCR: number;
    }[];
    const vat24 = buckets.find((b) => b.ftTaxCR === 24);
    expect(vat24).toBeDefined();
    expect(vat24!.ftAmount).toBeCloseTo(-80.65, 2); // -100 + 19.35
  });

  it('daily, monthly and yearly closing share one day without colliding', async () => {
    // The composite unique key discriminates by documentType: all three rows
    // carry closingDate 2026-12-01 and must coexist (verified against real
    // Postgres; this pins the discriminator so a revert re-breaks loudly).
    const { svc } = build();
    const create = jest.fn().mockResolvedValue({});
    const findFirst = jest.fn().mockResolvedValue(null);
    const tx = { myDataReceipt: { create, findFirst } } as never;

    await svc.recordDailyClosing(tx, 'b1', 'cc1', '2026-01-01');
    await svc.recordMonthlyClosing(tx, 'b1', '2026-01');
    await svc.recordYearlyClosing(tx, 'b1', '2026', '2026-01-01');

    expect(create).toHaveBeenCalledTimes(3);
    const rows = create.mock.calls.map(
      (c) =>
        c[0].data as {
          documentType: string;
          closingDate: Date;
          receiptCase: bigint;
          branchId: string;
        },
    );
    expect(rows.map((r) => r.documentType)).toEqual([
      'CLOSING',
      'MONTHLY_CLOSING',
      'YEARLY_CLOSING',
    ]);
    for (const r of rows) {
      expect(r.closingDate.toISOString()).toBe('2026-01-01T00:00:00.000Z');
      expect(r.branchId).toBe('b1');
    }
    expect(rows[0].receiptCase).toBe(RECEIPT_CASE_DAILY_CLOSING);
    expect(rows[1].receiptCase).toBe(RECEIPT_CASE_MONTHLY_CLOSING);
    expect(rows[2].receiptCase).toBe(RECEIPT_CASE_YEARLY_CLOSING);
    // Idempotency pre-checks must filter on the discriminator too — otherwise
    // a day-1 daily closing would shadow the monthly one again.
    expect(findFirst.mock.calls[1][0].where.documentType).toBe(
      'MONTHLY_CLOSING',
    );
    expect(findFirst.mock.calls[2][0].where.documentType).toBe(
      'YEARLY_CLOSING',
    );
  });
});

describe('MyDataService.operationIdFor', () => {
  it('returns a valid UUID-formatted idempotency key', () => {
    const id = MyDataService.operationIdFor('cmww261z1001lsx01gu8ebi0f');
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('is deterministic per receipt (retry returns the same key)', () => {
    const a = MyDataService.operationIdFor('cmww261z1001lsx01gu8ebi0f');
    const b = MyDataService.operationIdFor('cmww261z1001lsx01gu8ebi0f');
    expect(a).toBe(b);
  });

  it('differs between receipts', () => {
    expect(MyDataService.operationIdFor('r1')).not.toBe(
      MyDataService.operationIdFor('r2'),
    );
  });

  it('never emits the legacy ft-<cuid> form the sandbox rejects with HTTP 500', () => {
    const id = MyDataService.operationIdFor('cmww261z1001lsx01gu8ebi0f');
    expect(id.startsWith('ft-')).toBe(false);
  });
});
