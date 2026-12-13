import {
  hideProductionCost,
  hideProductionCosts,
} from './production-cost-visibility';

const entry = () => ({
  id: 'pe1',
  entryNo: 'PR-001',
  status: 'POSTED',
  ingredientCost: '12.50',
  additionalCost: '2.00',
  totalCost: '14.50',
  unitCost: '1.45',
  costs: [{ category: 'Gas', amount: '2.00', included: true }],
  lines: [
    { role: 'INPUT', quantity: '5', unitRate: '2.50', lineCost: '12.50' },
    { role: 'OUTPUT', quantity: '10', unitRate: '1.45', lineCost: '14.50' },
  ],
});

describe('hideProductionCost', () => {
  it('returns the entry untouched for a caller who may see costs', () => {
    const e = entry();
    expect(hideProductionCost(e, true)).toBe(e);
  });

  it('nulls every costing figure for a caller who may not', () => {
    const hidden = hideProductionCost(entry(), false);
    expect(hidden.ingredientCost).toBeNull();
    expect(hidden.additionalCost).toBeNull();
    expect(hidden.totalCost).toBeNull();
    expect(hidden.unitCost).toBeNull();
    expect(hidden.costs).toEqual([]);
    expect(hidden.lines.map((l) => [l.unitRate, l.lineCost])).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it('keeps the non-cost data a cook still needs (quantities, status, entryNo)', () => {
    const hidden = hideProductionCost(entry(), false);
    expect(hidden.entryNo).toBe('PR-001');
    expect(hidden.status).toBe('POSTED');
    expect(hidden.lines.map((l) => l.quantity)).toEqual(['5', '10']);
    expect(hidden.lines.map((l) => l.role)).toEqual(['INPUT', 'OUTPUT']);
  });

  it('does not add cost keys to an uncosted entry', () => {
    const bare: {
      id: string;
      lines: { quantity: string; unitRate?: unknown; lineCost?: unknown }[];
    } = { id: 'pe2', lines: [{ quantity: '1' }] };
    const hidden = hideProductionCost(bare, false);
    expect('costs' in hidden).toBe(false);
    expect(hidden.lines[0].unitRate).toBeNull();
  });

  it('maps a list', () => {
    const hidden = hideProductionCosts([entry(), entry()], false);
    expect(hidden).toHaveLength(2);
    expect(hidden.every((e) => e.totalCost === null)).toBe(true);
  });
});
