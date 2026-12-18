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

describe('MarketingService.audience cap', () => {
  it('caps the audience query at 500 customers', async () => {
    const prisma = {
      campaign: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'c1',
          channel: 'EMAIL',
          segment: 'ALL',
        }),
      },
      customer: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const time = { tzForBranch: jest.fn().mockResolvedValue('UTC') };
    const svc = new MarketingService(
      prisma as never,
      time as never,
      {} as never,
      {} as never,
    );
    await svc.audience('b1', 'c1');
    expect(prisma.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
