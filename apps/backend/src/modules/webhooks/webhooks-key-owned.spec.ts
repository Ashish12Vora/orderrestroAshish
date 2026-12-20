/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- jest mock calls are untyped by design */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { WebhooksService } from './webhooks.service';

describe('webhooks owned by an integration key', () => {
  const prisma = {
    webhookEndpoint: {
      count: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 'w1' }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      delete: jest.fn(),
    },
    webhookDelivery: { createMany: jest.fn() },
  };
  const svc = new WebhooksService(
    prisma as never,
    { get: () => 'k'.repeat(32), getOrThrow: () => 'k'.repeat(32) } as never,
  );
  beforeEach(() => jest.clearAllMocks());

  it('pins the subscription to the key and its location', async () => {
    prisma.webhookEndpoint.count.mockResolvedValue(0);
    jest
      .spyOn(svc as never, 'assertUrl' as never)
      .mockResolvedValue(undefined as never);
    await svc.createForKey(
      { id: 'k1', restaurantId: 'r1', branchId: 'b1' },
      { url: 'https://x.test/h', events: ['order.ready'] },
    );
    expect(prisma.webhookEndpoint.create.mock.calls[0][0].data).toMatchObject({
      restaurantId: 'r1',
      integrationKeyId: 'k1',
      branchId: 'b1',
    });
  });

  it('caps how many a key can hold', async () => {
    prisma.webhookEndpoint.count.mockResolvedValue(10);
    await expect(
      svc.createForKey(
        { id: 'k1', restaurantId: 'r1', branchId: null },
        { url: 'https://x.test/h', events: ['order.ready'] },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('only deletes its own', async () => {
    prisma.webhookEndpoint.findFirst.mockResolvedValue(null);
    await expect(
      svc.removeForKey('k1', 'someone-elses'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.webhookEndpoint.findFirst.mock.calls[0][0].where).toEqual({
      id: 'someone-elses',
      integrationKeyId: 'k1',
    });
    expect(prisma.webhookEndpoint.delete).not.toHaveBeenCalled();
  });

  it('delivers only to subscriptions for that location, and not from a revoked key', async () => {
    await svc.emit('r1', 'order.ready', { branchId: 'b2' });
    const where = prisma.webhookEndpoint.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain('"branchId":"b2"');
    expect(JSON.stringify(where)).toContain('"revokedAt":null');
  });
});
