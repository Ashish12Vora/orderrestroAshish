import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { updateSupplierSchema } from '@nodedr-restaurant/types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

const meta: ArgumentMetadata = { type: 'body', metatype: Object };

describe('supplier update body validation', () => {
  const pipe = new ZodValidationPipe(updateSupplierSchema);

  it('rejects an empty name', () => {
    expect(() => pipe.transform({ name: '' }, meta)).toThrow(
      BadRequestException,
    );
  });

  it('accepts a partial body and does not fill in defaults', () => {
    expect(pipe.transform({ name: 'Acme' }, meta)).toEqual({ name: 'Acme' });
  });
});
