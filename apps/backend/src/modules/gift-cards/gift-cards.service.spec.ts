import { GiftCardsService } from './gift-cards.service';

describe('GiftCardsService.list', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      giftCard: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new GiftCardsService(prisma as never);
    await svc.list('b1');
    expect(prisma.giftCard.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
