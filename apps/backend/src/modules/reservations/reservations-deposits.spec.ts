/* eslint-disable @typescript-eslint/require-await -- hand-built in-memory Prisma fake */
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ReservationsService } from './reservations.service';

type PayRow = {
  id: string;
  kind: 'PAYMENT' | 'REFUND';
  amount: Prisma.Decimal;
  method: string;
  reference?: string;
  reason?: string;
  idempotencyKey?: string;
};

function makeService() {
  const state = {
    reservation: {
      id: 'r1',
      branchId: 'b1',
      status: 'CONFIRMED' as string,
      deposit: new Prisma.Decimal(1000),
      depositStatus: 'REQUESTED' as string,
      depositAppliedOrderId: null as string | null,
      depositAppliedPaymentId: null as string | null,
    },
    payments: [] as PayRow[],
    order: {
      id: 'o1',
      branchId: 'b1',
      status: 'OPEN' as string,
      totalAmount: new Prisma.Decimal(5000),
    },
    orderPayments: [] as { amount: Prisma.Decimal }[],
  };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'r1' }]),
    reservation: {
      findFirst: jest.fn(async () => state.reservation),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.reservation, data);
        return state.reservation;
      }),
    },
    reservationPayment: {
      groupBy: jest.fn(async () => {
        const byKind = new Map<string, Prisma.Decimal>();
        for (const p of state.payments) {
          byKind.set(
            p.kind,
            (byKind.get(p.kind) ?? new Prisma.Decimal(0)).plus(p.amount),
          );
        }
        return [...byKind].map(([kind, amount]) => ({
          kind,
          _sum: { amount },
        }));
      }),
      findFirst: jest.fn(
        async ({
          where,
        }: {
          where: { kind: string; idempotencyKey: string };
        }) =>
          state.payments.find(
            (p) =>
              p.kind === where.kind &&
              p.idempotencyKey === where.idempotencyKey,
          ) ?? null,
      ),
      create: jest.fn(async ({ data }: { data: Omit<PayRow, 'id'> }) => {
        const row = { id: `rp-${state.payments.length + 1}`, ...data };
        state.payments.push(row);
        return row;
      }),
    },
    order: {
      findFirst: jest.fn(async () => state.order),
    },
    payment: {
      aggregate: jest.fn(async () => ({
        _sum: {
          amount: state.orderPayments.reduce(
            (a, p) => a.plus(p.amount),
            new Prisma.Decimal(0),
          ),
        },
      })),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 'pay-deposit-1', ...data };
        state.orderPayments.push({
          amount: data.amount as Prisma.Decimal,
        });
        return row;
      }),
    },
    refund: {
      aggregate: jest.fn(async () => ({
        _sum: { amount: new Prisma.Decimal(0) },
      })),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(tx)),
  };
  const realtime = { emitToBranch: jest.fn() };
  const svc = new ReservationsService(
    prisma as never,
    realtime as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { svc, state, tx };
}

describe('ReservationsService deposits', () => {
  it('records full and partial payments into PAID / PARTIALLY_PAID', async () => {
    const { svc } = makeService();

    const partial = await svc.recordDepositPayment(
      'b1',
      'r1',
      { amount: 400, method: 'CASH' },
      'u1',
    );
    expect(partial).toMatchObject({
      requested: 1000,
      paid: 400,
      net: 400,
      status: 'PARTIALLY_PAID',
    });

    const full = await svc.recordDepositPayment(
      'b1',
      'r1',
      { amount: 600, method: 'UPI', reference: 'upi-ref-1' },
      'u1',
    );
    expect(full).toMatchObject({ paid: 1000, net: 1000, status: 'PAID' });
  });

  it('rejects overpayment beyond the outstanding balance', async () => {
    const { svc } = makeService();
    await svc.recordDepositPayment(
      'b1',
      'r1',
      { amount: 900, method: 'CASH' },
      'u1',
    );
    await expect(
      svc.recordDepositPayment(
        'b1',
        'r1',
        { amount: 200, method: 'CASH' },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('is idempotent for a replayed payment key', async () => {
    const { svc, state } = makeService();
    const dto = {
      amount: 500,
      method: 'CARD' as const,
      idempotencyKey: 'attempt-1',
    };

    const first = await svc.recordDepositPayment('b1', 'r1', dto, 'u1');
    const replay = await svc.recordDepositPayment('b1', 'r1', dto, 'u1');

    expect(first.net).toBe(500);
    expect(replay.net).toBe(500);
    expect(state.payments).toHaveLength(1);
  });

  it('refunds partially and fully, ending at REFUNDED', async () => {
    const { svc } = makeService();
    await svc.recordDepositPayment(
      'b1',
      'r1',
      { amount: 1000, method: 'CASH' },
      'u1',
    );

    const partial = await svc.refundDeposit(
      'b1',
      'r1',
      {
        amount: 250,
        method: 'CASH',
        reason: 'Guest changed to a smaller party',
      },
      'u2',
    );
    expect(partial).toMatchObject({
      refunded: 250,
      net: 750,
      status: 'PARTIALLY_PAID',
    });

    const full = await svc.refundDeposit(
      'b1',
      'r1',
      { amount: 750, method: 'CASH', reason: 'Reservation cancelled by phone' },
      'u2',
    );
    expect(full).toMatchObject({ net: 0, status: 'REFUNDED' });

    await expect(
      svc.refundDeposit(
        'b1',
        'r1',
        { amount: 1, method: 'CASH', reason: 'one more' },
        'u2',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cannot lower the requested amount below money already received', async () => {
    const { svc } = makeService();
    await svc.recordDepositPayment(
      'b1',
      'r1',
      { amount: 400, method: 'CASH' },
      'u1',
    );

    await expect(svc.setDeposit('b1', 'r1', 300)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const raised = await svc.setDeposit('b1', 'r1', 1500);
    expect(raised).toMatchObject({
      requested: 1500,
      net: 400,
      status: 'PARTIALLY_PAID',
    });
  });

  it('applies the held deposit to an open bill exactly once, as a Payment', async () => {
    const { svc, state } = makeService();
    await svc.recordDepositPayment(
      'b1',
      'r1',
      { amount: 1000, method: 'UPI' },
      'u1',
    );

    const applied = await svc.applyDeposit('b1', 'r1', { orderId: 'o1' }, 'u1');

    expect(applied).toMatchObject({
      status: 'APPLIED',
      appliedOrderId: 'o1',
      appliedPaymentId: 'pay-deposit-1',
    });
    expect(state.orderPayments).toHaveLength(1);
    expect(state.orderPayments[0].amount.toNumber()).toBe(1000);

    await expect(
      svc.applyDeposit('b1', 'r1', { orderId: 'o1' }, 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    // Applied money is refunded through the bill, not the deposit endpoint.
    await expect(
      svc.refundDeposit(
        'b1',
        'r1',
        { amount: 100, method: 'CASH', reason: 'changed mind' },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to apply more than the bill still owes', async () => {
    const { svc, state } = makeService();
    state.order.totalAmount = new Prisma.Decimal(500);
    await svc.recordDepositPayment(
      'b1',
      'r1',
      { amount: 1000, method: 'CASH' },
      'u1',
    );

    await expect(
      svc.applyDeposit('b1', 'r1', { orderId: 'o1' }, 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(state.orderPayments).toHaveLength(0);
  });
});
