import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import {
  stationSchema,
  updateMenuCategorySchema,
  updateMenuItemSchema,
  updateModifierGroupSchema,
} from '@nodedr-restaurant/types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

const meta: ArgumentMetadata = { type: 'body', metatype: Object };

describe('menu body validation', () => {
  it('station rejects an empty name and accepts a valid one', () => {
    const pipe = new ZodValidationPipe(stationSchema);
    expect(() => pipe.transform({ name: '' }, meta)).toThrow(
      BadRequestException,
    );
    expect(pipe.transform({ name: 'Grill' }, meta)).toEqual({ name: 'Grill' });
  });

  it('category update rejects an empty name and keeps omitted fields out', () => {
    const pipe = new ZodValidationPipe(updateMenuCategorySchema);
    expect(() => pipe.transform({ name: '' }, meta)).toThrow(
      BadRequestException,
    );
    expect(pipe.transform({ name: 'Mains' }, meta)).toEqual({ name: 'Mains' });
  });

  it('item update rejects an empty name and does not fill in defaults', () => {
    const pipe = new ZodValidationPipe(updateMenuItemSchema);
    expect(() => pipe.transform({ name: '' }, meta)).toThrow(
      BadRequestException,
    );
    expect(pipe.transform({ name: 'Soup' }, meta)).toEqual({ name: 'Soup' });
  });

  it('modifier-group update rejects an empty name and strips foreign branch ids', () => {
    const pipe = new ZodValidationPipe(updateModifierGroupSchema);
    expect(() => pipe.transform({ name: '' }, meta)).toThrow(
      BadRequestException,
    );
    // branchId is a scalar on ModifierGroup: an unvalidated body would mass-assign it.
    expect(pipe.transform({ name: 'Crust', branchId: 'other' }, meta)).toEqual({
      name: 'Crust',
    });
  });
});
