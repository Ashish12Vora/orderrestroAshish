import { DeliveryService } from './delivery.service';

function buildService() {
  const prisma = {
    deliveryZone: { findMany: jest.fn().mockResolvedValue([]) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    order: { groupBy: jest.fn().mockResolvedValue([]) },
  };
  const service = new DeliveryService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, prisma };
}

describe('DeliveryService list caps', () => {
  it('caps zones at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listZones('b1');
    expect(prisma.deliveryZone.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });

  it('caps drivers at 500 rows', async () => {
    const { service, prisma } = buildService();
    await service.listDrivers('b1');
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
