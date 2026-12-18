import { StaffApiKeysService } from './staff-api-keys.service';

describe('StaffApiKeysService list cap', () => {
  it('caps staff API key list at 500 rows', async () => {
    const prisma = {
      staffApiKey: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new StaffApiKeysService(prisma as never);
    await service.list({ id: 'u1' } as never);
    expect(prisma.staffApiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
