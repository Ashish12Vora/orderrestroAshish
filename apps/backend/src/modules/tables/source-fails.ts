export type SourceFail = { fails: number; until: number };

/**
 * Keep the wrong-code tracker bounded without forgiving anyone. Wiping the whole
 * map at the limit would let a flood of throwaway keys reset a blocked
 * source's lockout, so instead: drop lapsed blocks first, then partial strike
 * counts (oldest first), and only as a last resort the oldest active blocks.
 */
export function trimSourceFails(
  map: Map<string, SourceFail>,
  max: number,
  now: number = Date.now(),
): void {
  if (map.size <= max) return;
  for (const [k, v] of map) if (v.until !== 0 && v.until <= now) map.delete(k);
  if (map.size <= max) return;
  for (const [k, v] of map) {
    if (map.size <= max) return;
    if (v.until === 0) map.delete(k);
  }
  for (const k of map.keys()) {
    if (map.size <= max) return;
    map.delete(k);
  }
}
