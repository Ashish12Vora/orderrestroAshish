import { IntegrationApiKeysService } from './integration-api-keys.service';

describe('IntegrationApiKeysService list cap', () => {
  it('caps integration API key list at 500 rows', async () => {
    const prisma = {
      integrationApiKey: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new IntegrationApiKeysService(prisma as never, {} as never);
    await service.list({ restaurantId: 'r1' } as never);
    expect(prisma.integrationApiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
