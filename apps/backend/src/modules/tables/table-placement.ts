// Where a new table goes on a floor plan so it never lands on top of one that
// is already there. Cells follow the same 20px-gutter grid the bulk creator uses.
export interface Rect {
  posX: number;
  posY: number;
  width: number;
  height: number;
}

const GUTTER = 20;

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.posX < b.posX + b.width &&
    b.posX < a.posX + a.width &&
    a.posY < b.posY + b.height &&
    b.posY < a.posY + a.height
  );
}

/** True when `rect` sits on top of any of `others`. */
export function overlapsAny(rect: Rect, others: Rect[]): boolean {
  return others.some((o) => overlaps(rect, o));
}

/**
 * The first `count` free grid cells, left to right then top to bottom, that
 * clear every existing table (and each other).
 */
export function freeSlots(
  existing: Rect[],
  size: { width: number; height: number },
  count: number,
  columns: number,
): { posX: number; posY: number }[] {
  const cols = Math.max(1, columns);
  const taken = [...existing];
  const slots: { posX: number; posY: number }[] = [];
  for (let i = 0; slots.length < count; i += 1) {
    const cell: Rect = {
      posX: GUTTER + (i % cols) * (size.width + GUTTER),
      posY: GUTTER + Math.floor(i / cols) * (size.height + GUTTER),
      width: size.width,
      height: size.height,
    };
    // Keep the gutter between neighbours, not just avoid overlap.
    const padded = taken.map((r) => ({
      posX: r.posX - GUTTER + 1,
      posY: r.posY - GUTTER + 1,
      width: r.width + 2 * GUTTER - 2,
      height: r.height + 2 * GUTTER - 2,
    }));
    if (overlapsAny(cell, padded)) continue;
    taken.push(cell);
    slots.push({ posX: cell.posX, posY: cell.posY });
  }
  return slots;
}
