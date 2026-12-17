import { BadRequestException, ArgumentMetadata } from '@nestjs/common';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { MenuController } from './menu.controller';
import { MenuService } from './menu.service';
import { updateMenuCategorySchema, updateMenuItemSchema, stationSchema } from '@nodedr-restaurant/types';

describe('MenuController validation', () => {
  const menuService = {
    createStation: jest.fn().mockResolvedValue({ id: 's1', name: 'Grill' }),
    updateCategory: jest.fn().mockResolvedValue({ id: 'c1', name: 'Mains' }),
    updateItem: jest.fn().mockResolvedValue({ id: 'i1', name: 'Soup' }),
  } as unknown as MenuService;

  const branchAccess = { assertAccess: jest.fn().mockResolvedValue(undefined) } as never;

  const controller = new MenuController(menuService, branchAccess);

  it('createStation rejects empty name', async () => {
    const pipe = new ZodValidationPipe(stationSchema);
    expect(() => pipe.transform({ name: '' } as unknown, { type: 'body', name: 'body' } as ArgumentMetadata)).toThrow(BadRequestException);
  });

  it('createStation accepts valid body', async () => {
    const pipe = new ZodValidationPipe(stationSchema);
    const validated = pipe.transform(
      { name: 'Grill' } as unknown,
      { type: 'body', name: 'body' } as ArgumentMetadata,
    );
    await expect(
      controller.createStation({ restaurantId: 'r1' } as never, 'b1', validated as { name: string; printerName?: string }),
    ).resolves.toEqual({ id: 's1', name: 'Grill' });
    expect(menuService.createStation).toHaveBeenCalledWith('b1', 'Grill', undefined);
  });

  it('updateCategory rejects empty name', async () => {
    const pipe = new ZodValidationPipe(updateMenuCategorySchema);
    expect(() => pipe.transform({ name: '' } as unknown, { type: 'body', name: 'body' } as ArgumentMetadata)).toThrow(BadRequestException);
  });

  it('updateCategory accepts valid body', async () => {
    const pipe = new ZodValidationPipe(updateMenuCategorySchema);
    const validated = pipe.transform(
      { name: 'Mains' } as unknown,
      { type: 'body', name: 'body' } as ArgumentMetadata,
    );
    await expect(
      controller.updateCategory({ restaurantId: 'r1' } as never, 'b1', 'c1', validated),
    ).resolves.toEqual({ id: 'c1', name: 'Mains' });
    expect(menuService.updateCategory).toHaveBeenCalledWith('b1', 'c1', { name: 'Mains' });
  });

  it('updateItem rejects empty name', async () => {
    const pipe = new ZodValidationPipe(updateMenuItemSchema);
    expect(() => pipe.transform({ name: '' } as unknown, { type: 'body', name: 'body' } as ArgumentMetadata)).toThrow(BadRequestException);
  });

  it('updateItem accepts valid body', async () => {
    const pipe = new ZodValidationPipe(updateMenuItemSchema);
    const validated = pipe.transform(
      { name: 'Soup' } as unknown,
      { type: 'body', name: 'body' } as ArgumentMetadata,
    );
    await expect(
      controller.updateItem({ restaurantId: 'r1' } as never, 'b1', 'i1', validated),
    ).resolves.toEqual({ id: 'i1', name: 'Soup' });
    expect(menuService.updateItem).toHaveBeenCalledWith('b1', 'i1', undefined, { name: 'Soup' });
  });

  it('partial update bodies do not fill in schema defaults', async () => {
    const meta = { type: 'body', name: 'body' } as ArgumentMetadata;
    expect(
      new ZodValidationPipe(updateMenuItemSchema).transform({ name: 'Soup' } as unknown, meta),
    ).toEqual({ name: 'Soup' });
    expect(
      new ZodValidationPipe(updateMenuCategorySchema).transform({ name: 'Mains' } as unknown, meta),
    ).toEqual({ name: 'Mains' });
  });
});
