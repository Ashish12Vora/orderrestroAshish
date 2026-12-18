/* eslint-disable @typescript-eslint/no-unsafe-assignment -- hand-built prisma/notifications fakes and jest asymmetric matchers */
import { Prisma } from '@prisma/client';
import { ReservationsService } from './reservations.service';

function buildService(overrides: {
  due?: unknown[];
  claimCount?: number;
  notifyError?: Error;
  emailConfigured?: boolean;
  emailError?: Error;
  branches?: unknown[];
  branchSettings?: {
    reservationEmailsEnabled?: boolean;
    reservationRemindersEnabled?: boolean;
    reservationReminderLeadHours?: number;
  };
}) {
  const reservation = {
    id: 'res-1',
    branchId: 'branch-1',
    customerName: 'Ada Lovelace',
    guestCount: 4,
    reservedAt: new Date(Date.now() + 3 * 60 * 60 * 1000),
    status: 'CONFIRMED',
    reminderSentAt: null,
  };
  const created = {
    ...reservation,
    email: 'ada@example.com',
    phone: null,
    channel: 'STAFF',
    tableId: null,
    publicToken: 'public-token-for-res-1',
  };
  const prisma = {
    reservation: {
      findMany: jest.fn().mockResolvedValue(overrides.due ?? [reservation]),
      updateMany: jest
        .fn()
        .mockResolvedValue({ count: overrides.claimCount ?? 1 }),
      update: jest.fn().mockResolvedValue(reservation),
      create: jest.fn().mockResolvedValue(created),
    },
    branch: {
      findUnique: jest.fn().mockResolvedValue({
        name: 'Demo Bistro',
        phone: '+91 12345',
        reservationEmailsEnabled:
          overrides.branchSettings?.reservationEmailsEnabled ?? true,
        reservationRemindersEnabled:
          overrides.branchSettings?.reservationRemindersEnabled ?? true,
        reservationReminderLeadHours:
          overrides.branchSettings?.reservationReminderLeadHours ?? 24,
        restaurant: { timezone: 'Asia/Kolkata' },
      }),
      findMany: jest.fn().mockResolvedValue(
        overrides.branches ?? [
          {
            id: 'branch-1',
            reservationRemindersEnabled: true,
            reservationReminderLeadHours: 24,
          },
        ],
      ),
    },
    $transaction: jest.fn((fn: (tx: unknown) => unknown) =>
      Promise.resolve(
        fn({
          reservation: { create: prismaReservationCreate(created) },
          table: { update: jest.fn().mockResolvedValue({}) },
        }),
      ),
    ),
  };
  function prismaReservationCreate(value: unknown) {
    return jest.fn().mockResolvedValue(value);
  }
  const notifications = {
    notifyByPermission: overrides.notifyError
      ? jest.fn().mockRejectedValue(overrides.notifyError)
      : jest.fn().mockResolvedValue(undefined),
  };
  const realtime = { emitToBranch: jest.fn() };
  const webhooks = { emitForBranch: jest.fn() };
  const email = {
    isConfigured: jest.fn(() => overrides.emailConfigured ?? false),
    send: overrides.emailError
      ? jest.fn().mockRejectedValue(overrides.emailError)
      : jest.fn().mockResolvedValue(undefined),
  };
  const service = new ReservationsService(
    prisma as never,
    realtime as never,
    notifications as never,
    webhooks as never,
    email as never,
  );
  return {
    service,
    prisma,
    notifications,
    realtime,
    email,
    reservation,
    created,
  };
}

describe('ReservationsService.sendReminderReminders', () => {
  it('reminds staff about due reservations and claims them first', async () => {
    const { service, prisma, notifications, realtime, reservation } =
      buildService({});

    const result = await service.sendReminderReminders();

    expect(prisma.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ['RESERVED', 'CONFIRMED'] },
          reminderSentAt: null,
          reservedAt: expect.objectContaining({
            gte: expect.any(Date),
            lt: expect.any(Date),
          }),
        }),
      }),
    );
    expect(prisma.reservation.updateMany).toHaveBeenCalledWith({
      where: { id: 'res-1', reminderSentAt: null },
      data: { reminderSentAt: expect.any(Date) },
    });
    expect(notifications.notifyByPermission).toHaveBeenCalledWith(
      'branch-1',
      'reservations.manage',
      expect.objectContaining({
        type: 'reservation.reminder',
        entityId: reservation.id,
      }),
    );
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      'branch-1',
      'reservation.reminder',
      { id: 'res-1' },
    );
    expect(result).toEqual({ sent: 1, reservationIds: ['res-1'] });
  });

  it('scopes the sweep to one branch when branchId is given', async () => {
    const { service, prisma } = buildService({ due: [] });

    const result = await service.sendReminderReminders('branch-9');

    expect(prisma.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: 'branch-9' }),
      }),
    );
    expect(result).toEqual({ sent: 0, reservationIds: [] });
  });

  it('does not notify when the claim was already taken', async () => {
    const { service, notifications, realtime } = buildService({
      claimCount: 0,
    });

    const result = await service.sendReminderReminders();

    expect(notifications.notifyByPermission).not.toHaveBeenCalled();
    expect(realtime.emitToBranch).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, reservationIds: [] });
  });

  it('releases the claim when notifying fails so the next sweep retries', async () => {
    const { service, prisma, realtime } = buildService({
      notifyError: new Error('smtp down'),
    });

    const result = await service.sendReminderReminders();

    expect(prisma.reservation.update).toHaveBeenCalledWith({
      where: { id: 'res-1' },
      data: { reminderSentAt: null },
    });
    expect(realtime.emitToBranch).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, reservationIds: [] });
  });

  it('emails the guest a reminder when SMTP is configured and an address is on file', async () => {
    const { service, email } = buildService({
      emailConfigured: true,
      due: [{ ...reservationFixture(), email: 'ada@example.com' }],
    });

    const result = await service.sendReminderReminders('branch-1');

    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'ada@example.com',
        subject: expect.stringContaining('Demo Bistro'),
        text: expect.stringContaining('Ada Lovelace'),
      }),
    );
    expect(result).toEqual({ sent: 1, reservationIds: ['res-1'] });
  });

  it('does not email the guest when the staff notify failed and the claim was released', async () => {
    const { service, email } = buildService({
      emailConfigured: true,
      notifyError: new Error('db down'),
      due: [{ ...reservationFixture(), email: 'ada@example.com' }],
    });

    const result = await service.sendReminderReminders();

    expect(email.send).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
  });

  it('skips a branch entirely when its reminders are switched off', async () => {
    const { service, notifications, prisma } = buildService({
      branches: [
        {
          id: 'branch-1',
          reservationRemindersEnabled: false,
          reservationReminderLeadHours: 24,
        },
      ],
    });

    const result = await service.sendReminderReminders();

    expect(result).toEqual({ sent: 0, reservationIds: [] });
    expect(notifications.notifyByPermission).not.toHaveBeenCalled();
    expect(prisma.reservation.updateMany).not.toHaveBeenCalled();
  });

  it('only reminds inside the branch lead time', async () => {
    const due = [
      {
        ...reservationFixture(),
        reservedAt: new Date(Date.now() + 30 * 60 * 60 * 1000),
      },
    ];

    const narrow = buildService({
      due,
      branches: [
        {
          id: 'branch-1',
          reservationRemindersEnabled: true,
          reservationReminderLeadHours: 24,
        },
      ],
    });
    expect((await narrow.service.sendReminderReminders()).sent).toBe(0);
    expect(narrow.notifications.notifyByPermission).not.toHaveBeenCalled();

    const wide = buildService({
      due,
      branches: [
        {
          id: 'branch-1',
          reservationRemindersEnabled: true,
          reservationReminderLeadHours: 48,
        },
      ],
    });
    expect((await wide.service.sendReminderReminders()).sent).toBe(1);
  });

  it('puts the guest manage/cancel link in the reminder email when a public base URL is configured', async () => {
    const previous = process.env.PUBLIC_BASE_URL;
    process.env.PUBLIC_BASE_URL = 'https://example.com/';
    try {
      const { service, email } = buildService({
        emailConfigured: true,
        due: [
          {
            ...reservationFixture(),
            email: 'ada@example.com',
            publicToken: 'guest-token-1234567890',
          },
        ],
      });

      await service.sendReminderReminders('branch-1');

      expect(email.send).toHaveBeenCalledWith(
        expect.objectContaining({
          text: expect.stringContaining(
            'https://example.com/reservations/cancel/guest-token-1234567890',
          ),
        }),
      );
    } finally {
      if (previous === undefined) delete process.env.PUBLIC_BASE_URL;
      else process.env.PUBLIC_BASE_URL = previous;
    }
  });

  it('backfills a public token for older reservations when emailing the guest', async () => {
    const previous = process.env.PUBLIC_BASE_URL;
    process.env.PUBLIC_BASE_URL = 'https://example.com';
    try {
      const { service, prisma, email } = buildService({
        emailConfigured: true,
        due: [{ ...reservationFixture(), email: 'ada@example.com' }],
      });

      await service.sendReminderReminders('branch-1');

      expect(prisma.reservation.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'res-1' },
          data: { publicToken: expect.any(String) },
        }),
      );
      expect(email.send).toHaveBeenCalledWith(
        expect.objectContaining({
          text: expect.stringContaining(
            'https://example.com/reservations/cancel/',
          ),
        }),
      );
    } finally {
      if (previous === undefined) delete process.env.PUBLIC_BASE_URL;
      else process.env.PUBLIC_BASE_URL = previous;
    }
  });
});

function reservationFixture() {
  return {
    id: 'res-1',
    branchId: 'branch-1',
    customerName: 'Ada Lovelace',
    guestCount: 4,
    reservedAt: new Date(Date.now() + 3 * 60 * 60 * 1000),
    status: 'CONFIRMED',
    reminderSentAt: null,
    email: null as string | null,
  };
}

describe('ReservationsService.create guest confirmation email', () => {
  const dto = {
    customerName: 'Ada Lovelace',
    guestCount: 4,
    reservedAt: new Date(Date.now() + 26 * 60 * 60 * 1000),
    email: 'ada@example.com',
  };

  it('sends a confirmation email when SMTP is configured', async () => {
    const { service, email } = buildService({ emailConfigured: true });

    const created = await service.create('branch-1', dto as never);

    expect(created.id).toBe('res-1');
    expect(email.isConfigured).toHaveBeenCalled();
    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'ada@example.com',
        subject: expect.stringContaining('Reservation confirmed'),
        text: expect.stringContaining('4 guest(s)'),
      }),
    );
  });

  it('skips the confirmation when the branch has guest emails switched off', async () => {
    const { service, email } = buildService({
      emailConfigured: true,
      branchSettings: { reservationEmailsEnabled: false },
    });

    const created = await service.create('branch-1', dto as never);

    expect(created.id).toBe('res-1');
    expect(email.send).not.toHaveBeenCalled();
  });

  it('skips the email when SMTP is not configured, without failing the booking', async () => {
    const { service, email } = buildService({ emailConfigured: false });

    const created = await service.create('branch-1', dto as never);

    expect(created.id).toBe('res-1');
    expect(email.send).not.toHaveBeenCalled();
  });

  it('still returns the booking when sending the email fails', async () => {
    const { service, email } = buildService({
      emailConfigured: true,
      emailError: new Error('smtp down'),
    });

    const created = await service.create('branch-1', dto as never);

    expect(created.id).toBe('res-1');
    expect(email.send).toHaveBeenCalled();
  });
});

describe('ReservationsService.create idempotency', () => {
  const existing = {
    id: 'res-1',
    branchId: 'b1',
    idempotencyKey: 'booking-key-1',
    customerName: 'Ada',
    guestCount: 2,
    reservedAt: new Date(Date.now() + 3_600_000),
    status: 'RESERVED',
  };
  const dto = {
    customerName: 'Ada',
    guestCount: 2,
    reservedAt: new Date(Date.now() + 3_600_000),
    durationMinutes: 90,
    idempotencyKey: 'booking-key-1',
  };

  function buildDedupeService(findFirst: jest.Mock, txCreate: jest.Mock) {
    const prisma = {
      reservation: { findFirst, create: txCreate },
      branch: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ autoConfirmReservations: false }),
      },
      $transaction: jest.fn((fn: (tx: unknown) => unknown) =>
        fn({
          reservation: { create: txCreate },
          table: { update: jest.fn().mockResolvedValue({}) },
        }),
      ),
    };
    return new ReservationsService(
      prisma as never,
      { emitToBranch: jest.fn() } as never,
      { notifyByPermission: jest.fn().mockResolvedValue(undefined) } as never,
      { emitForBranch: jest.fn() } as never,
      {
        isConfigured: () => false,
        send: jest.fn().mockResolvedValue(undefined),
      } as never,
    );
  }

  it('returns the existing booking for a repeated key without creating again', async () => {
    const findFirst = jest.fn().mockResolvedValue(existing);
    const txCreate = jest.fn();
    const svc = buildDedupeService(findFirst, txCreate);
    const result = await svc.create('b1', dto);
    expect(result).toBe(existing);
    expect(txCreate).not.toHaveBeenCalled();
  });

  it('returns the winning booking when the unique index races a concurrent create', async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);
    const txCreate = jest.fn().mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    const svc = buildDedupeService(findFirst, txCreate);
    const result = await svc.create('b1', dto);
    expect(result).toBe(existing);
  });
});
