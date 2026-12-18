import { ingredientUpdateSchema } from '@nodedr-restaurant/types';

describe('ingredientUpdateSchema', () => {
  it('leaves omitted fields out instead of resetting them to defaults', () => {
    expect(
      ingredientUpdateSchema.parse({ storageLocation: 'Freezer' }),
    ).toEqual({ storageLocation: 'Freezer' });
  });

  it('accepts location, cost and unit changes', () => {
    expect(
      ingredientUpdateSchema.parse({
        storageLocation: 'Dry store',
        costPerUnit: '42.5',
        unit: 'KG',
      }),
    ).toEqual({ storageLocation: 'Dry store', costPerUnit: 42.5, unit: 'KG' });
  });

  it('rejects fields a client must not set (stock, branch)', () => {
    expect(
      ingredientUpdateSchema.safeParse({ currentStock: 999 }).success,
    ).toBe(false);
    expect(ingredientUpdateSchema.safeParse({ branchId: 'x' }).success).toBe(
      false,
    );
  });

  it('rejects a conversion equal to the new stock unit', () => {
    expect(
      ingredientUpdateSchema.safeParse({
        unit: 'G',
        conversions: [{ unit: 'G', per: 1 }],
      }).success,
    ).toBe(false);
  });
});
