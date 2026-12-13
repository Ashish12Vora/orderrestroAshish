import { MarketingService } from './marketing.service';

describe('MarketingService.listCoupons', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      coupon: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new MarketingService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await svc.listCoupons('b1');
    expect(prisma.coupon.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});

describe('MarketingService.listPromotions', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      promotion: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new MarketingService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await svc.listPromotions('b1');
    expect(prisma.promotion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});

describe('MarketingService.listCampaigns', () => {
  it('caps the branch-wide list at 500 newest rows', async () => {
    const prisma = {
      campaign: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new MarketingService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await svc.listCampaigns('b1');
    expect(prisma.campaign.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
