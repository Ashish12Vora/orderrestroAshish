/* eslint-disable @typescript-eslint/no-unsafe-member-access -- jest mock call args are untyped by design */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { SessionUser } from '@nodedr-restaurant/types';
import { BranchesService } from './branches.service';

const user = { id: 'u1', restaurantId: 'r1' } as unknown as SessionUser;
const source = {
  id: 'b1',
  country: 'US',
  taxRegime: 'US_SALES_TAX',
  taxMode: 'EXCLUSIVE',
  taxLabel: null,
  taxId: 'X',
};

function build(opts: { source?: unknown; categories?: unknown[] } = {}) {
  const tx = {
    branch: {
      findFirst: jest
        .fn()
        .mockResolvedValue('source' in opts ? opts.source : source),
      create: jest.fn().mockResolvedValue({ id: 'b2' }),
    },
    userBranch: { create: jest.fn() },
    menuCategory: {
      findMany: jest.fn().mockResolvedValue(opts.categories ?? []),
      create: jest.fn().mockResolvedValue({ id: 'c2' }),
    },
    menuItem: { create: jest.fn() },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  return { svc: new BranchesService(prisma as never), tx };
}

describe('BranchesService.create', () => {
  it('creates the branch in the caller restaurant, inherits tax setup and links the creator', async () => {
    const { svc, tx } = build();
    await svc.create(user, { name: 'Downtown' });
    expect(tx.branch.create.mock.calls[0][0].data).toMatchObject({
      restaurantId: 'r1',
      name: 'Downtown',
      country: 'US',
      taxMode: 'EXCLUSIVE',
      taxId: 'X',
    });
    expect(tx.userBranch.create).toHaveBeenCalledWith({
      data: { userId: 'u1', branchId: 'b2' },
    });
    expect(tx.menuItem.create).not.toHaveBeenCalled();
  });

  it('refuses to copy a menu without a source, and a source from another restaurant', async () => {
    await expect(
      build().svc.create(user, { name: 'A', copyMenu: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      build({ source: null }).svc.create(user, {
        name: 'A',
        copyFromBranchId: 'other',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('copies plain items and skips combos and weighed items', async () => {
    const item = (o: object) => ({
      name: 'n',
      price: 5,
      taxRatePercent: 0,
      allergens: [],
      sortOrder: 0,
      ...o,
    });
    const { svc, tx } = build({
      categories: [
        {
          name: 'Mains',
          sortOrder: 0,
          isActive: true,
          showOnWebsite: true,
          items: [
            item({}),
            item({ isCombo: true }),
            item({ soldByWeight: true }),
          ],
        },
      ],
    });
    const r = await svc.create(user, {
      name: 'B',
      copyFromBranchId: 'b1',
      copyMenu: true,
    });
    expect(r).toMatchObject({
      copiedCategories: 1,
      copiedItems: 1,
      skippedItems: 2,
    });
    expect(tx.menuItem.create.mock.calls[0][0].data).toMatchObject({
      branchId: 'b2',
      categoryId: 'c2',
    });
  });
});
