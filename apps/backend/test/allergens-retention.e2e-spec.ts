import { BadRequestException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../src/audit/audit.service';
import { BranchAccessService } from '../src/common/services/branch-access.service';
import { BranchTimeService } from '../src/common/services/branch-time.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { StockService } from '../src/modules/inventory/stock.service';
import { MenuService } from '../src/modules/menu/menu.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';

const run = process.env.ALLERGENS_E2E ? describe : describe.skip;
run('Retiring products with allergen evidence', () => {
  const prisma = new PrismaService();
  const menu = new MenuService(
    prisma,
    new AuditService(prisma),
    new BranchTimeService(prisma),
    new RealtimeGateway(
      new JwtService(),
      prisma,
      new BranchAccessService(prisma),
    ),
  );
  const inventory = new InventoryService(prisma, new StockService(prisma));
  let branchId: string;
  let categoryId: string;

  beforeAll(async () => {
    const restaurant = await prisma.restaurant.create({
      data: { name: `Allergen retention ${randomUUID()}` },
    });
    const branch = await prisma.branch.create({
      data: { restaurantId: restaurant.id, name: 'Retention test branch' },
    });
    branchId = branch.id;
    categoryId = (
      await prisma.menuCategory.create({
        data: { branchId, name: 'Retention test menu' },
      })
    ).id;
  });
  afterAll(() => prisma.$disconnect());

  const item = (name: string) =>
    prisma.menuItem.create({
      data: { branchId, categoryId, name, price: 10 },
    });
  const ingredient = (name: string) =>
    prisma.ingredient.create({ data: { branchId, name, unit: 'KG' } });
  const supplier = (name: string) =>
    prisma.supplier.create({ data: { branchId, name } });
  const group = (name: string) =>
    prisma.modifierGroup.create({
      data: {
        branchId,
        name,
        modifiers: {
          create: [
            { name: 'Declared option', isDefault: true },
            { name: 'Remaining option' },
          ],
        },
      },
      include: { modifiers: { orderBy: { name: 'asc' } } },
    });
  const recordEvidence = async (
    entity: { ingredientId?: string; menuItemId?: string; modifierId?: string },
    supplierId: string | null = null,
  ) => {
    const sourceId = randomUUID();
    const subject = await prisma.allergenSubject.create({
      data: {
        branchId,
        ...entity,
        revisions: {
          create: {
            sourceIds: [sourceId],
            catalogVersion: 'retention-test',
            catalog: [{ code: 'milk', name: 'Milk' }],
            sourceScope: 'Synthetic whole-product declaration',
            createdById: 'retention-test-author',
            createdByName: 'Retention test author',
            sources: {
              create: {
                id: sourceId,
                supplierId,
                reference: 'Retained synthetic source',
                evidenceDate: '2026-01-01',
                results: { milk: 'PRESENT' },
              },
            },
          },
        },
      },
    });
    return subject.id;
  };
  const retainedSource = (subjectId: string) =>
    prisma.allergenSource.findFirstOrThrow({
      where: { revision: { subjectId } },
    });

  it('retires an unordered menu item instead of deleting its declaration history', async () => {
    const dish = await item('Never ordered, already declared');
    const subjectId = await recordEvidence({ menuItemId: dish.id });

    await expect(menu.deleteItem(branchId, dish.id)).resolves.toMatchObject({
      ok: true,
      softDeleted: true,
    });
    expect(
      await prisma.menuItem.findUnique({ where: { id: dish.id } }),
    ).toMatchObject({ isActive: false });
    expect(await retainedSource(subjectId)).toMatchObject({
      reference: 'Retained synthetic source',
      results: { milk: 'PRESENT' },
    });
  });

  it('can remove an unordered declared modifier while saving the rest of its group', async () => {
    const options = await group('Editable declaration group');
    const [declared, remaining] = options.modifiers;
    const subjectId = await recordEvidence({ modifierId: declared.id });

    const edited = await menu.updateModifierGroup(branchId, options.id, {
      name: 'Edited group',
      modifiers: [
        {
          id: remaining.id,
          name: 'Renamed remaining option',
          priceAdjustment: 2,
          isDefault: false,
          sortOrder: 0,
        },
      ],
    });
    expect(edited.name).toBe('Edited group');
    expect(edited.modifiers).toHaveLength(1);
    expect(edited.modifiers[0].name).toBe('Renamed remaining option');
    expect(
      await prisma.modifier.findUnique({ where: { id: declared.id } }),
    ).toMatchObject({ isActive: false, isDefault: false });
    expect(await retainedSource(subjectId)).toMatchObject({
      results: { milk: 'PRESENT' },
    });
  });

  it('explains how to retain a modifier group whose options have declaration history', async () => {
    const options = await group('Retained declaration group');
    await recordEvidence({ modifierId: options.modifiers[0].id });

    await expect(
      menu.deleteModifierGroup(branchId, options.id),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      menu.deleteModifierGroup(branchId, options.id),
    ).rejects.toThrow(/allergen.*[Rr]emove.*menu items/);
    expect(
      await prisma.modifierGroup.findUnique({ where: { id: options.id } }),
    ).not.toBeNull();
  });

  it('directs ingredient deletion to deactivation without losing its evidence', async () => {
    const product = await ingredient('Retained declared ingredient');
    const subjectId = await recordEvidence({ ingredientId: product.id });

    await expect(
      inventory.deleteIngredient(branchId, product.id),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      inventory.deleteIngredient(branchId, product.id),
    ).rejects.toThrow(/allergen.*deactivate/i);
    await inventory.updateIngredient(branchId, product.id, { isActive: false });
    expect(await retainedSource(subjectId)).toMatchObject({
      results: { milk: 'PRESENT' },
    });
  });

  it('directs supplier deletion to deactivation while keeping its source reference', async () => {
    const vendor = await supplier('Retained evidence supplier');
    const product = await ingredient('Product with retained supplier');
    const subjectId = await recordEvidence(
      { ingredientId: product.id },
      vendor.id,
    );

    await expect(
      inventory.deleteSupplier(branchId, vendor.id),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(inventory.deleteSupplier(branchId, vendor.id)).rejects.toThrow(
      /allergen.*deactivate/i,
    );
    await inventory.updateSupplier(branchId, vendor.id, { isActive: false });
    expect(await retainedSource(subjectId)).toMatchObject({
      supplierId: vendor.id,
    });
  });

  it('still physically deletes unused products and groups with no evidence', async () => {
    const dish = await item('Unused item');
    const product = await ingredient('Unused ingredient');
    const vendor = await supplier('Unused supplier');
    const options = await group('Unused options');

    await expect(menu.deleteItem(branchId, dish.id)).resolves.toMatchObject({
      softDeleted: false,
    });
    await inventory.deleteIngredient(branchId, product.id);
    await inventory.deleteSupplier(branchId, vendor.id);
    await menu.deleteModifierGroup(branchId, options.id);
    expect(
      await prisma.menuItem.findUnique({ where: { id: dish.id } }),
    ).toBeNull();
    expect(
      await prisma.ingredient.findUnique({ where: { id: product.id } }),
    ).toBeNull();
    expect(
      await prisma.supplier.findUnique({ where: { id: vendor.id } }),
    ).toBeNull();
    expect(
      await prisma.modifierGroup.findUnique({ where: { id: options.id } }),
    ).toBeNull();
  });
});
