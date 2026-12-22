import {
  resolveAllergens,
  type AllergenGraph,
  type AllergenNode,
} from './allergen-resolver';

const NOW = new Date('2026-12-01T12:00:00Z');
const node = (key: string, result = 'DECLARED_ABSENT'): AllergenNode => ({
  key,
  name: key,
  active: true,
  identity: { name: key },
  dependencies: [],
  legacy: [],
  observedSupplierIds: [],
  unknownProvenance: false,
  revisions: [
    {
      id: `${key}-v1`,
      parentIds: [],
      sourceScope: 'Whole product',
      sources: [
        {
          reference: 'Supplier declaration',
          evidenceDate: '2026-11-30',
          supplierId: null,
          results: { milk: result as 'DECLARED_ABSENT' },
        },
      ],
    },
  ],
  reviews: [],
});
const graph = (...nodes: AllergenNode[]): AllergenGraph => ({
  enabled: true,
  catalogVersion: 'v1',
  catalog: [{ code: 'milk', name: 'Milk' }],
  nodes: Object.fromEntries(nodes.map((n) => [n.key, n])),
});
function review(g: AllergenGraph, key: string) {
  const n = g.nodes[key];
  n.reviews.push({
    id: `${key}-review-${n.reviews.length}`,
    revisionId: n.revisions.at(-1)!.id,
    parentIds: resolveAllergens(g, key, NOW).reviewHeads,
    fingerprint: resolveAllergens(g, key, NOW).fingerprint,
    coverageConfirmed: true,
    reviewedAt: NOW.toISOString(),
    nextReviewAt: null,
  });
}

describe('allergen composition', () => {
  it('does not choose between concurrent reviews by wall-clock time', () => {
    const g = graph(node('a'));
    review(g, 'a');
    g.nodes.a.reviews[0].nextReviewAt = '2026-11-30T12:00:00Z';
    g.nodes.a.reviews.push({
      ...g.nodes.a.reviews[0],
      id: 'other-review',
      reviewedAt: '2026-12-01T13:00:00Z',
      nextReviewAt: null,
    });
    const result = resolveAllergens(g, 'a', NOW);
    expect(result.summary.complete).toBe(false);
    expect(result.summary.results[0].state).toBe('UNKNOWN');
    expect(result.reasons.join(' ')).toContain('Conflicting reviews');
    review(g, 'a');
    expect(resolveAllergens(g, 'a', NOW).summary.complete).toBe(true);
  });
  it('keeps historical positive evidence when an unknown replacement is reviewed', () => {
    const g = graph(node('a', 'PRESENT'));
    review(g, 'a');
    g.nodes.a.revisions.push({
      ...node('replacement', 'UNKNOWN').revisions[0],
      id: 'a-v2',
      parentIds: ['a-v1'],
    });
    review(g, 'a');
    const result = resolveAllergens(g, 'a', NOW);
    expect(result.summary.complete).toBe(false);
    expect(result.summary.results[0].state).toBe('PRESENT');
  });
  it('flags a whole-product absence that contradicts a reviewed ingredient', () => {
    const g = graph(node('dish'), node('cream', 'PRESENT'));
    g.nodes.dish.dependencies = [{ key: 'cream', kind: 'recipe' }];
    review(g, 'cream');
    review(g, 'dish');
    const result = resolveAllergens(g, 'dish', NOW);
    expect(result.summary.results[0].state).toBe('PRESENT');
    expect(result.summary.complete).toBe(false);
    expect(result.reasons.join(' ')).toContain('contradicts');
  });
  it('does not infer absence from empty legacy data, an empty catalog or an unreviewed declaration', () => {
    const g = graph(node('dish'));
    expect(resolveAllergens(g, 'dish', NOW).summary.complete).toBe(false);
    expect(resolveAllergens(g, 'dish', NOW).summary.results[0].state).toBe(
      'UNKNOWN',
    );
    review(g, 'dish');
    expect(resolveAllergens(g, 'dish', NOW).summary.complete).toBe(true);
    g.catalog = [];
    expect(resolveAllergens(g, 'dish', NOW).summary.complete).toBe(false);
  });
  it('propagates nested unknowns and known warnings without allowing a parent review to override them', () => {
    const g = graph(node('dish'), node('sauce'), node('milk', 'PRESENT'));
    g.nodes.dish.dependencies = [
      { key: 'sauce', kind: 'recipe', quantity: '1' },
    ];
    g.nodes.sauce.dependencies = [
      { key: 'milk', kind: 'recipe', quantity: '1' },
    ];
    review(g, 'dish');
    const result = resolveAllergens(g, 'dish', NOW);
    expect(result.summary.complete).toBe(false);
    expect(result.summary.results[0].state).toBe('PRESENT');
    expect(result.reasons.some((r) => r.includes('sauce'))).toBe(true);
  });
  it('invalidates dependent reviews after a substitution or a new child review', () => {
    const g = graph(node('dish'), node('ingredient'));
    g.nodes.dish.dependencies = [
      { key: 'ingredient', kind: 'recipe', quantity: '1' },
    ];
    review(g, 'ingredient');
    review(g, 'dish');
    expect(resolveAllergens(g, 'dish', NOW).summary.complete).toBe(true);
    g.nodes.ingredient.identity = { name: 'Replacement product' };
    expect(resolveAllergens(g, 'dish', NOW).summary.complete).toBe(false);
    review(g, 'ingredient');
    expect(resolveAllergens(g, 'dish', NOW).summary.complete).toBe(false);
    review(g, 'dish');
    expect(resolveAllergens(g, 'dish', NOW).summary.complete).toBe(true);
  });
  it('does not subtract allergens for a removal modifier', () => {
    const g = graph(node('no-milk'), node('milk', 'PRESENT'));
    g.nodes['no-milk'].dependencies = [
      { key: 'milk', kind: 'modifier', quantity: '-1' },
    ];
    review(g, 'milk');
    review(g, 'no-milk');
    const result = resolveAllergens(g, 'no-milk', NOW);
    expect(result.summary.results[0].state).toBe('PRESENT');
    expect(result.summary.complete).toBe(false);
  });
  it('fails closed for cycles and missing ingredients but retains positive declarations', () => {
    const g = graph(node('a', 'MAY_CONTAIN'), node('b'));
    g.nodes.a.dependencies = [{ key: 'b', kind: 'recipe' }];
    g.nodes.b.dependencies = [
      { key: 'a', kind: 'recipe' },
      { key: 'missing', kind: 'recipe' },
    ];
    const result = resolveAllergens(g, 'a', NOW);
    expect(result.summary.complete).toBe(false);
    expect(result.summary.results[0].state).toBe('MAY_CONTAIN');
  });
  it('keeps competing revision heads incomplete and allows an explicit reconciliation', () => {
    const g = graph(node('a'));
    review(g, 'a');
    g.nodes.a.revisions.push({
      ...g.nodes.a.revisions[0],
      id: 'a-v2',
      parentIds: [],
    });
    review(g, 'a');
    expect(resolveAllergens(g, 'a', NOW).summary.complete).toBe(false);
    g.nodes.a.revisions.push({
      ...g.nodes.a.revisions[0],
      id: 'a-v3',
      parentIds: ['a-v1', 'a-v2'],
    });
    review(g, 'a');
    expect(resolveAllergens(g, 'a', NOW).summary.complete).toBe(true);
  });
  it('expires review and source deadlines without a database edit', () => {
    const g = graph(node('a'));
    review(g, 'a');
    g.nodes.a.reviews[0].nextReviewAt = '2026-12-02T12:00:00Z';
    expect(resolveAllergens(g, 'a', NOW).summary.complete).toBe(true);
    expect(
      resolveAllergens(g, 'a', new Date('2026-12-03')).summary.complete,
    ).toBe(false);
    g.nodes.a.reviews[0].nextReviewAt = null;
    g.nodes.a.revisions[0].sources[0].validUntil = '2026-11-30T12:00:00Z';
    review(g, 'a');
    expect(resolveAllergens(g, 'a', NOW).summary.complete).toBe(false);
  });
  it('invalidates supplier changes and unmapped legacy warnings', () => {
    const g = graph(node('a'));
    review(g, 'a');
    g.nodes.a.observedSupplierIds = ['new-supplier'];
    expect(resolveAllergens(g, 'a', NOW).summary.complete).toBe(false);
    g.nodes.a.legacy = ['sesame'];
    const result = resolveAllergens(g, 'a', NOW);
    expect(result.summary.legacyWarnings).toEqual(['sesame']);
    expect(result.summary.complete).toBe(false);
  });
  it('keeps previous reviewed positive evidence visible until a replacement is reviewed', () => {
    const g = graph(node('a', 'PRESENT'));
    review(g, 'a');
    g.nodes.a.revisions.push({
      ...node('replacement').revisions[0],
      id: 'a-v2',
      parentIds: ['a-v1'],
    });
    expect(resolveAllergens(g, 'a', NOW).summary.results[0].state).toBe(
      'PRESENT',
    );
    review(g, 'a');
    expect(resolveAllergens(g, 'a', NOW).summary.results[0].state).toBe(
      'DECLARED_ABSENT',
    );
  });
  it('keeps internal sources and reviewer metadata out of the public summary', () => {
    const g = graph(node('a'));
    review(g, 'a');
    const serialized = JSON.stringify(resolveAllergens(g, 'a', NOW).summary);
    expect(serialized).not.toContain('Supplier declaration');
    expect(serialized).not.toContain('review-0');
    expect(serialized).not.toContain('fingerprint');
  });
});
