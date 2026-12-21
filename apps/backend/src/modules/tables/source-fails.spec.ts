import { trimSourceFails, type SourceFail } from './source-fails';

const NOW = 1_000_000;

describe('trimSourceFails', () => {
  it('does nothing under the limit', () => {
    const m = new Map<string, SourceFail>([['a', { fails: 1, until: 0 }]]);
    trimSourceFails(m, 5, NOW);
    expect(m.size).toBe(1);
  });

  it('keeps an active block when a flood of strikes arrives', () => {
    const m = new Map<string, SourceFail>([
      ['blocked', { fails: 0, until: NOW + 60_000 }],
    ]);
    for (let i = 0; i < 20; i++) m.set(`s${i}`, { fails: 1, until: 0 });
    trimSourceFails(m, 10, NOW);
    expect(m.size).toBeLessThanOrEqual(10);
    expect(m.get('blocked')).toEqual({ fails: 0, until: NOW + 60_000 });
  });

  it('drops lapsed blocks first', () => {
    const m = new Map<string, SourceFail>([
      ['old', { fails: 0, until: NOW - 1 }],
      ['strike', { fails: 2, until: 0 }],
    ]);
    trimSourceFails(m, 1, NOW);
    expect(m.has('old')).toBe(false);
    expect(m.has('strike')).toBe(true);
  });

  it('evicts oldest blocks only when nothing else is left', () => {
    const m = new Map<string, SourceFail>([
      ['b1', { fails: 0, until: NOW + 1 }],
      ['b2', { fails: 0, until: NOW + 2 }],
      ['b3', { fails: 0, until: NOW + 3 }],
    ]);
    trimSourceFails(m, 2, NOW);
    expect([...m.keys()]).toEqual(['b2', 'b3']);
  });
});
