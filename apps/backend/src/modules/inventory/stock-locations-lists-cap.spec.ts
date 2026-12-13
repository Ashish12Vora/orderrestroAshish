import { StockLocationsService } from './stock-locations.service';

describe('StockLocationsService list cap', () => {
  it('caps stock locations at 500 rows', async () => {
    const prisma = {
      stockLocation: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new StockLocationsService(prisma as never, {} as never);
    await service.list('b1');
    expect(prisma.stockLocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
