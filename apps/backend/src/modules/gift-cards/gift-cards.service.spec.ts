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

describe('GiftCardsService.issue value ceiling', () => {
  const make = () => {
    const prisma = {
      giftCard: { create: jest.fn().mockResolvedValue({ id: 'g1' }) },
    };
    return { prisma, svc: new GiftCardsService(prisma as never) };
  };
  afterEach(() => delete process.env.GIFT_CARD_MAX_VALUE);

  it('refuses a card above the default ceiling', async () => {
    const { prisma, svc } = make();
    await expect(svc.issue('b1', { initialValue: 100_001 })).rejects.toThrow(
      /cannot be worth more/,
    );
    expect(prisma.giftCard.create).not.toHaveBeenCalled();
  });

  it('issues a card at the ceiling', async () => {
    const { prisma, svc } = make();
    await svc.issue('b1', { initialValue: 100_000 });
    expect(prisma.giftCard.create).toHaveBeenCalled();
  });

  it('honours GIFT_CARD_MAX_VALUE', async () => {
    process.env.GIFT_CARD_MAX_VALUE = '500';
    const { svc } = make();
    await expect(svc.issue('b1', { initialValue: 501 })).rejects.toThrow();
    await expect(svc.issue('b1', { initialValue: 500 })).resolves.toBeDefined();
  });
});
