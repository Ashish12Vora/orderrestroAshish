import { freeSlots, overlapsAny } from './table-placement';

const size = { width: 80, height: 80 };
const at = (posX: number, posY: number) => ({ posX, posY, ...size });

describe('table placement', () => {
  it('uses the first cell on an empty floor', () => {
    expect(freeSlots([], size, 1, 4)).toEqual([{ posX: 20, posY: 20 }]);
  });

  it('skips cells that already hold a table', () => {
    expect(freeSlots([at(20, 20)], size, 1, 4)).toEqual([
      { posX: 120, posY: 20 },
    ]);
  });

  it('keeps a batch from overlapping the floor or itself', () => {
    const slots = freeSlots([at(20, 20), at(120, 20)], size, 3, 2);
    expect(slots).toEqual([
      { posX: 20, posY: 120 },
      { posX: 120, posY: 120 },
      { posX: 20, posY: 220 },
    ]);
    const rects = slots.map((s) => ({ ...s, ...size }));
    rects.forEach((r, i) =>
      expect(
        overlapsAny(r, [
          at(20, 20),
          at(120, 20),
          ...rects.filter((_, j) => j !== i),
        ]),
      ).toBe(false),
    );
  });

  it('detects a table dropped on another', () => {
    expect(overlapsAny(at(20, 20), [at(60, 60)])).toBe(true);
    expect(overlapsAny(at(20, 20), [at(100, 20)])).toBe(false);
  });

  it('skips a partly covered cell of a different size', () => {
    expect(
      freeSlots([{ posX: 20, posY: 20, width: 200, height: 80 }], size, 1, 4),
    ).toEqual([{ posX: 320, posY: 20 }]);
  });
});
