import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { SessionUser } from '@nodedr-restaurant/types';
import { PrismaService } from '../../prisma/prisma.service';

export interface CreateBranchInput {
  name: string;
  address?: string;
  phone?: string;
  /** Branch whose country, tax setup and (optionally) menu the new one starts from. */
  copyFromBranchId?: string;
  /** Copy categories and plain items from copyFromBranchId. */
  copyMenu?: boolean;
}

/**
 * Adds a branch to an existing restaurant. Everything a branch owns (menu, tables,
 * stock, orders) starts empty; the only things carried over are the regional/tax
 * settings and, if asked, a plain copy of the menu. Combos, weighed items, kitchen
 * stations, courses, modifiers, recipes and stock links are NOT copied: they point at
 * records that belong to the source branch, so each branch sets them up itself.
 */
@Injectable()
export class BranchesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(user: SessionUser, input: CreateBranchInput) {
    if (input.copyMenu && !input.copyFromBranchId) {
      throw new BadRequestException('Choose a branch to copy the menu from');
    }
    return this.prisma.$transaction(async (tx) => {
      const source = input.copyFromBranchId
        ? await tx.branch.findFirst({
            where: {
              id: input.copyFromBranchId,
              restaurantId: user.restaurantId,
              isActive: true,
            },
          })
        : await tx.branch.findFirst({
            where: { restaurantId: user.restaurantId, isActive: true },
            orderBy: { createdAt: 'asc' },
          });
      if (input.copyFromBranchId && !source) {
        throw new NotFoundException('Source branch not found');
      }
      const branch = await tx.branch.create({
        data: {
          restaurantId: user.restaurantId,
          name: input.name,
          address: input.address,
          phone: input.phone,
          ...(source && {
            country: source.country,
            taxRegime: source.taxRegime,
            taxMode: source.taxMode,
            taxLabel: source.taxLabel,
            taxId: source.taxId,
          }),
        },
      });
      // The creator can open the new branch even if their role is not an "all branches" one.
      await tx.userBranch.create({
        data: { userId: user.id, branchId: branch.id },
      });

      let copiedCategories = 0;
      let copiedItems = 0;
      let skippedItems = 0;
      if (input.copyMenu && source) {
        const categories = await tx.menuCategory.findMany({
          where: { branchId: source.id },
          orderBy: { sortOrder: 'asc' },
          include: { items: { orderBy: { sortOrder: 'asc' } } },
        });
        for (const cat of categories) {
          const created = await tx.menuCategory.create({
            data: {
              branchId: branch.id,
              name: cat.name,
              sortOrder: cat.sortOrder,
              isActive: cat.isActive,
              showOnWebsite: cat.showOnWebsite,
            },
          });
          copiedCategories += 1;
          for (const it of cat.items) {
            if (it.isCombo || it.soldByWeight) {
              skippedItems += 1;
              continue;
            }
            await tx.menuItem.create({
              data: {
                branchId: branch.id,
                categoryId: created.id,
                name: it.name,
                sku: it.sku,
                description: it.description,
                imageUrl: it.imageUrl,
                price: it.price,
                taxRatePercent: it.taxRatePercent,
                costPrice: it.costPrice,
                halfPrice: it.halfPrice,
                prepTimeMinutes: it.prepTimeMinutes,
                calories: it.calories,
                isVeg: it.isVeg,
                isVegan: it.isVegan,
                isJain: it.isJain,
                isHalal: it.isHalal,
                isGlutenFree: it.isGlutenFree,
                spiceLevel: it.spiceLevel,
                allergens: it.allergens,
                availableFrom: it.availableFrom,
                availableTo: it.availableTo,
                barcode: it.barcode,
                isActive: it.isActive,
                sortOrder: it.sortOrder,
              },
            });
            copiedItems += 1;
          }
        }
      }
      return { branch, copiedCategories, copiedItems, skippedItems };
    });
  }
}
