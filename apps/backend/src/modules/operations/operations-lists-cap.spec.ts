import { OperationsService } from './operations.service';

describe('OperationsService listEquipment cap', () => {
  it('caps equipment at 500 rows', async () => {
    const prisma = {
      equipment: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const time = { tzForBranch: jest.fn().mockResolvedValue('UTC') };
    const service = new OperationsService(prisma as never, time as never);
    await service.listEquipment('b1');
    expect(prisma.equipment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
