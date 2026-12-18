import { setComboComponentsSchema } from '@nodedr-restaurant/types';

describe('setComboComponentsSchema bounds', () => {
  const components = [{ componentItemId: 'onion', quantity: 1 }];

  it('accepts a lone bound (the server resolves it against the stored pair)', () => {
    expect(
      setComboComponentsSchema.safeParse({ components, minSelect: 2 }).success,
    ).toBe(true);
    expect(
      setComboComponentsSchema.safeParse({ components, maxSelect: 6 }).success,
    ).toBe(true);
    expect(setComboComponentsSchema.safeParse({ components }).success).toBe(
      true,
    );
  });

  it('rejects both bounds sent with min above max', () => {
    expect(
      setComboComponentsSchema.safeParse({
        components,
        minSelect: 5,
        maxSelect: 4,
      }).success,
    ).toBe(false);
  });

  it('accepts both bounds sent in order, including fixed-recipe zeros', () => {
    expect(
      setComboComponentsSchema.safeParse({
        components,
        minSelect: 4,
        maxSelect: 4,
      }).success,
    ).toBe(true);
    expect(
      setComboComponentsSchema.safeParse({
        components,
        minSelect: 0,
        maxSelect: 0,
      }).success,
    ).toBe(true);
  });
});
