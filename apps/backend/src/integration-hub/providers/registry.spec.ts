import { listProviders } from './registry';

describe('provider countries', () => {
  const byKey = new Map(listProviders().map((p) => [p.key, p]));

  it('offers the US marketplaces only for the United States', () => {
    for (const key of ['doordash', 'ubereats', 'grubhub', 'us-order-hub']) {
      expect(byKey.get(key)?.countries).toEqual(['US']);
    }
  });

  it('keeps Zomato and Swiggy for India and the generic aggregator everywhere', () => {
    expect(byKey.get('zomato')?.countries).toEqual(['IN']);
    expect(byKey.get('swiggy')?.countries).toEqual(['IN']);
    expect(byKey.get('aggregator')?.countries).toBeUndefined();
  });

  it('gives every webhook provider a distinct order source', () => {
    const sources = listProviders().map(
      (p) => (p as { source?: string }).source ?? p.key,
    );
    expect(new Set(sources).size).toBe(sources.length);
  });
});
