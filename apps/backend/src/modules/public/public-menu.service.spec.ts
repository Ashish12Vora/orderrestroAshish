/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- jest mock call arguments are untyped by design */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PublicMenuService } from './public-menu.service';
import { SessionError } from '../tables/table-sessions.service';

const QR_TOKEN = 'qr-token-for-table-7';

const openOrder = {
  id: 'o1',
  orderNumber: '20261207-0001',
  totalAmount: new Prisma.Decimal('1250.00'),
  status: 'OPEN',
  createdById: 'staff-1',
  guestName: 'Ama',
};

function build(opts: { requireTableSession?: boolean } = {}) {
  const table = {
    id: 't1',
    number: 7,
    name: null,
    qrToken: QR_TOKEN,
    assignedWaiterId: null,
    floor: {
      branchId: 'b1',
      branch: {
        id: 'b1',
        restaurantId: 'r1',
        restaurant: {
          requireTableSession: opts.requireTableSession ?? false,
          nfcTablesEnabled: true,
          autoTableSessions: true,
        },
      },
    },
  };
  const prisma = {
    table: { findUnique: jest.fn().mockResolvedValue(table) },
    order: {
      findFirst: jest.fn().mockResolvedValue(openOrder),
      update: jest.fn().mockResolvedValue(openOrder),
    },
    gatewayPayment: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const gateways = { active: jest.fn().mockResolvedValue(null) };
  const gatewayPayments = {
    create: jest.fn().mockResolvedValue({
      id: 'gp1',
      type: 'push',
      status: 'CREATED',
      amountMinor: 125000,
      currency: 'KES',
    }),
  };
  const realtime = { emitToBranch: jest.fn() };
  const sessions = { assertGrant: jest.fn().mockResolvedValue(true) };
  const service = new PublicMenuService(
    prisma as never,
    {} as never, // ordersService: not touched by requestPayment
    { notifyByPermission: jest.fn() } as never,
    realtime as never,
    gateways as never,
    gatewayPayments as never,
    sessions as never,
    {} as never, // ratings
    {} as never, // allergens
  );
  return {
    service,
    prisma,
    gateways,
    gatewayPayments,
    realtime,
    sessions,
    table,
  };
}

const mpesaActive = () => ({
  connection: { provider: 'mpesa', enabled: true },
  adapter: {},
});

describe('PublicMenuService.requestPayment', () => {
  describe('cash', () => {
    it('records the request on the order and notifies the branch', async () => {
      const { service, prisma, realtime, gatewayPayments } = build();

      const res = await service.requestPayment(QR_TOKEN, 'o1', 'CASH');

      expect(res).toEqual({ ok: true, method: 'CASH' });
      const update = prisma.order.update.mock.calls[0][0];
      expect(update.where).toEqual({ id: 'o1' });
      expect(update.data.paymentRequestMethod).toBe('CASH');
      expect(update.data.paymentRequestedAt).toBeInstanceOf(Date);
      expect(gatewayPayments.create).not.toHaveBeenCalled();
      expect(realtime.emitToBranch).toHaveBeenCalledWith(
        'b1',
        'payment.requested',
        expect.objectContaining({
          orderId: 'o1',
          orderNumber: '20261207-0001',
          tableId: 't1',
          tableName: 'Table 7',
          method: 'CASH',
          totalAmount: 1250,
        }),
      );
    });

    it('works on a bill that is already closed for payment (BILLED)', async () => {
      const { service, prisma } = build();
      prisma.order.findFirst.mockResolvedValue({
        ...openOrder,
        status: 'BILLED',
      });

      await expect(
        service.requestPayment(QR_TOKEN, 'o1', 'CASH'),
      ).resolves.toEqual({ ok: true, method: 'CASH' });
      expect(prisma.order.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('card', () => {
    it('records CARD and notifies the branch without charging', async () => {
      const { service, prisma, realtime, gatewayPayments } = build();

      const res = await service.requestPayment(QR_TOKEN, 'o1', 'CARD');

      expect(res).toEqual({ ok: true, method: 'CARD' });
      expect(prisma.order.update.mock.calls[0][0].data.paymentRequestMethod).toBe(
        'CARD',
      );
      expect(gatewayPayments.create).not.toHaveBeenCalled();
      expect(realtime.emitToBranch).toHaveBeenCalledWith(
        'b1',
        'payment.requested',
        expect.objectContaining({ method: 'CARD' }),
      );
    });
  });

  describe('M-Pesa', () => {
    it('starts a push payment for the bill and returns its provider details', async () => {
      const { service, prisma, gateways, gatewayPayments, realtime } = build();
      gateways.active.mockResolvedValue(mpesaActive());
      prisma.gatewayPayment.findUnique.mockResolvedValue({
        providerRef: 'ws_CO_123',
      });

      const res = await service.requestPayment(QR_TOKEN, 'o1', 'MPESA', {
        phone: '+254 712 345 678',
        origin: 'https://shop.example',
      });

      // Normalised to the Daraja format, and the amount comes from the server bill.
      expect(gatewayPayments.create).toHaveBeenCalledWith(
        'r1',
        'b1',
        'o1',
        'staff-1',
        {
          customerPhone: '254712345678',
          customerName: 'Ama',
          origin: 'https://shop.example',
        },
      );
      expect(res).toEqual({
        ok: true,
        method: 'MPESA',
        payment: {
          id: 'gp1',
          providerRef: 'ws_CO_123',
          type: 'push',
          status: 'CREATED',
          amountMinor: 125000,
          currency: 'KES',
        },
      });
      expect(prisma.order.update.mock.calls[0][0].data.paymentRequestMethod).toBe(
        'MPESA',
      );
      expect(realtime.emitToBranch).toHaveBeenCalledWith(
        'b1',
        'payment.requested',
        expect.objectContaining({ method: 'MPESA', gatewayPaymentId: 'gp1' }),
      );
    });

    it('refuses when M-Pesa is not the active gateway, touching nothing', async () => {
      const { service, prisma, gateways, gatewayPayments, realtime } = build();
      gateways.active.mockResolvedValue({
        connection: { provider: 'stripe' },
        adapter: {},
      });

      await expect(
        service.requestPayment(QR_TOKEN, 'o1', 'MPESA', {
          phone: '254712345678',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(gatewayPayments.create).not.toHaveBeenCalled();
      expect(prisma.order.update).not.toHaveBeenCalled();
      expect(realtime.emitToBranch).not.toHaveBeenCalled();
    });

    it('refuses when no gateway is switched on', async () => {
      const { service, gateways } = build();
      gateways.active.mockResolvedValue(null);

      await expect(
        service.requestPayment(QR_TOKEN, 'o1', 'MPESA', {
          phone: '254712345678',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses an unusable phone number before any push is sent', async () => {
      const { service, gateways, gatewayPayments } = build();
      gateways.active.mockResolvedValue(mpesaActive());

      await expect(
        service.requestPayment(QR_TOKEN, 'o1', 'MPESA', { phone: '12345' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(gatewayPayments.create).not.toHaveBeenCalled();
    });

    it('refuses an order that is no longer open', async () => {
      const { service, prisma, gateways } = build();
      prisma.order.findFirst.mockResolvedValue({
        ...openOrder,
        status: 'BILLED',
      });
      gateways.active.mockResolvedValue(mpesaActive());

      await expect(
        service.requestPayment(QR_TOKEN, 'o1', 'MPESA', {
          phone: '254712345678',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('guards', () => {
    it('does not find an order belonging to another table', async () => {
      const { service, prisma } = build();
      prisma.order.findFirst.mockResolvedValue(null);

      await expect(
        service.requestPayment(QR_TOKEN, 'other-order', 'CASH'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('needs a table session when the restaurant requires one', async () => {
      const { service, prisma, realtime, sessions } = build({
        requireTableSession: true,
      });
      sessions.assertGrant.mockRejectedValue(
        new SessionError('Scan the table again', 'TABLE_SESSION_REQUIRED'),
      );

      await expect(
        service.requestPayment(QR_TOKEN, 'o1', 'CASH'),
      ).rejects.toBeInstanceOf(SessionError);
      expect(prisma.order.update).not.toHaveBeenCalled();
      expect(realtime.emitToBranch).not.toHaveBeenCalled();
    });
  });
});
