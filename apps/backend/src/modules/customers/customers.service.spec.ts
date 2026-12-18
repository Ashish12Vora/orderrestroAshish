/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await -- hand-built prisma fakes, jest mocks are untyped by design */
import { Prisma } from '@prisma/client';
import { normalisePhone, phoneKey, phonesMatch } from '../../common/phone';
import { CustomersService } from './customers.service';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  branchId: 'b1',
  name: 'Asha',
  phone: '+91 98765 43210',
  email: null,
  loyaltyPoints: 12,
  walletBalance: new Prisma.Decimal(40),
  status: 'ACTIVE',
  allergies: null,
  createdAt: new Date('2026-01-01'),
  addresses: [],
  ...over,
});

function build(rows: unknown[] = []) {
  const prisma = {
    $executeRaw: jest.fn(async () => 0),
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    customer: {
      findFirst: jest.fn().mockResolvedValue(row()),
      findMany: jest.fn().mockResolvedValue(rows),
      create: jest.fn(async ({ data }: any) => ({ id: 'created-1', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'c1', ...data })),
    },
    customerAddress: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 'a1', ...data })),
    },
  };
  const svc = new CustomersService(prisma as never);
  return { svc, prisma, tx: prisma as never };
}

describe('phone identity helpers', () => {
  it('keys long numbers by last 10 digits, short ones by full digits', () => {
    expect(phoneKey('+91 98765 43210')).toBe('9876543210');
    expect(phoneKey('09876543210')).toBe('9876543210');
    expect(phoneKey('9876543210')).toBe('9876543210');
    expect(phoneKey('123456')).toBe('123456');
    expect(phoneKey('12345')).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });

  it('matches across formats and normalizes storage form', () => {
    expect(phonesMatch('+91 98765 43210', '98765 43210')).toBe(true);
    expect(phonesMatch('9876543210', '9876543211')).toBe(false);
    expect(normalisePhone(' +91 98765-43210 ')).toBe('+919876543210');
    expect(normalisePhone('098765 43210')).toBe('09876543210');
  });
});

describe('CustomersService.list', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const { svc, prisma } = build([row()]);
    await svc.list('b1');
    expect(prisma.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('keeps the cap when searching', async () => {
    const { svc, prisma } = build([row()]);
    await svc.list('b1', 'asha');
    expect(prisma.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});

describe('CustomersService.findByPhone', () => {
  it('returns only normalized matches with numeric wallet balance', async () => {
    const { svc } = build([
      row(),
      row({ id: 'c2', phone: '1112223333' }),
      row({ id: 'c3', phone: '09876543210' }),
    ]);
    const res = await svc.findByPhone('b1', '9876543210');
    expect(res.customers.map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(res.customers[0].walletBalance).toBe(40);
  });

  it('returns empty for very short numbers without querying', async () => {
    const { svc, prisma } = build([row()]);
    const res = await svc.findByPhone('b1', '123');
    expect(res).toEqual({ customers: [], suggestions: [] });
    expect(prisma.customer.findMany).not.toHaveBeenCalled();
  });

  it('suggests prefix matches while a number is still being typed', async () => {
    const { svc } = build([
      row({ id: 'c5', phone: '9876501111' }),
      row({ id: 'c6', phone: '9876502222' }),
      row({ id: 'c7', phone: '1112223333' }),
    ]);
    const res = await svc.findByPhone('b1', '98765');
    expect(res.customers).toEqual([]);
    expect(res.suggestions.map((c) => c.id)).toEqual(['c5', 'c6']);
  });
});

describe('CustomersService.create', () => {
  it('returns the existing record for a duplicate phone in another format', async () => {
    const { svc, prisma } = build([row()]);
    const created = await svc.create('b1', {
      name: 'Asha Again',
      phone: '09876543210',
    });
    expect(created.id).toBe('c1');
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it('creates with a normalized phone when the number is new', async () => {
    const { svc, prisma } = build([]);
    await svc.create('b1', {
      name: 'New Person',
      phone: '+91 99988 77766',
    });
    expect(prisma.customer.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ phone: '+919998877766' }),
    });
  });
});

describe('CustomersService.update phoneKey handling', () => {
  it('leaves the identity key untouched when no phone is written', async () => {
    const { svc, prisma } = build([]);
    await svc.update('b1', 'c1', { name: 'Asha R' });
    const data = prisma.customer.update.mock.calls[0][0].data;
    expect(data.phoneKey).toBeUndefined();
  });

  it('syncs the identity key when a phone is written', async () => {
    const { svc, prisma } = build([]);
    await svc.update('b1', 'c1', { phone: '+91 90000 11111' });
    const data = prisma.customer.update.mock.calls[0][0].data;
    expect(data.phone).toBe('+919000011111');
    expect(data.phoneKey).toBe('9000011111');
  });
});

describe('CustomersService.resolveForOrder', () => {
  it('explicit customerId always wins without querying', async () => {
    const { svc, prisma, tx } = build([row()]);
    const id = await svc.resolveForOrder(tx, 'b1', {
      customerId: 'explicit-1',
      phone: '9876543210',
      name: 'Whoever',
    });
    expect(id).toBe('explicit-1');
    expect(prisma.customer.findMany).not.toHaveBeenCalled();
  });

  it('links a unique phone match and backfills a missing name', async () => {
    const { svc, prisma, tx } = build([row({ name: null })]);
    const id = await svc.resolveForOrder(tx, 'b1', {
      phone: '098765 43210',
      name: 'Asha Rani',
    });
    expect(id).toBe('c1');
    expect(prisma.customer.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { name: 'Asha Rani' },
    });
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it('creates an opted-out record for a named first-timer', async () => {
    const { svc, prisma, tx } = build([]);
    const id = await svc.resolveForOrder(tx, 'b1', {
      phone: '9998877766',
      name: 'First Timer',
    });
    expect(id).toBe('created-1');
    expect(prisma.customer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'First Timer',
          marketingOptOut: true,
        }),
      }),
    );
  });

  it('does not create for a phone with no name', async () => {
    const { svc, prisma, tx } = build([]);
    const id = await svc.resolveForOrder(tx, 'b1', { phone: '9998877766' });
    expect(id).toBeNull();
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it('stays guest when several records share the number', async () => {
    const { svc, prisma, tx } = build([
      row(),
      row({ id: 'c9', phone: '9876543210' }),
    ]);
    const id = await svc.resolveForOrder(tx, 'b1', {
      phone: '9876543210',
      name: 'Asha',
    });
    expect(id).toBeNull();
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });
});
