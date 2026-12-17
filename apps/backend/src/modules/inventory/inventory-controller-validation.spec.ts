import { BadRequestException, ArgumentMetadata } from '@nestjs/common';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { supplierSchema } from '@nodedr-restaurant/types';

describe('InventoryController validation', () => {
  const inventoryService = {
    updateSupplier: jest.fn().mockResolvedValue({ id: 'sup1', name: 'Acme' }),
  } as unknown as InventoryService;

  const branchAccess = { assertAccess: jest.fn().mockResolvedValue(undefined) } as never;

  const controller = new InventoryController(
    inventoryService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    branchAccess,
  ) as unknown as InventoryController;

  it('updateSupplier rejects empty name', async () => {
    const pipe = new ZodValidationPipe(supplierSchema.partial());
    await expect(
      pipe.transform({ name: '' } as unknown, { type: 'body', name: 'body' } as ArgumentMetadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('updateSupplier accepts valid body', async () => {
    const pipe = new ZodValidationPipe(supplierSchema.partial());
    const validated = await pipe.transform(
      { name: 'Acme' } as unknown,
      { type: 'body', name: 'body' } as ArgumentMetadata,
    );
    await expect(
      controller.updateSupplier({ restaurantId: 'r1' } as never, 'b1', 'sup1', validated),
    ).resolves.toEqual({ id: 'sup1', name: 'Acme' });
    expect(inventoryService.updateSupplier).toHaveBeenCalledWith('b1', 'sup1', {
      name: 'Acme',
    });
  });
});
