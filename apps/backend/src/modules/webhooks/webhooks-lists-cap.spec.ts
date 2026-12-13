import { WebhooksService } from './webhooks.service';

describe('WebhooksService list cap', () => {
  it('caps webhook endpoints at 500 rows', async () => {
    const prisma = {
      webhookEndpoint: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new WebhooksService(prisma as never, {} as never);
    await service.list('r1');
    expect(prisma.webhookEndpoint.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
