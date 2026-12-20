export interface AvailabilityBranch {
  id: string;
  name: string;
}
export interface AvailabilityItem {
  id: string;
  branchId: string;
  name: string;
  isActive: boolean;
  price: { toString(): string } | number | string;
  category: { name: string };
}
export interface AvailabilityRow {
  category: string;
  name: string;
  cells: Record<
    string,
    { itemId: string; isActive: boolean; price: number } | null
  >;
}

/**
 * One row per (category, item name) across branches, with a cell per branch: the item's
 * id, whether it is switched on there, and its price there. Items are matched by name
 * (case-insensitive) because each branch owns its own copy; a branch without the item has
 * a null cell. Rows are ordered by category then name so the screen is stable.
 */
export function buildBranchAvailability(
  branches: AvailabilityBranch[],
  items: AvailabilityItem[],
): { branches: AvailabilityBranch[]; rows: AvailabilityRow[] } {
  const rows = new Map<string, AvailabilityRow>();
  for (const it of items) {
    const key = `${it.category.name.trim().toLowerCase()}|${it.name.trim().toLowerCase()}`;
    let row = rows.get(key);
    if (!row) {
      row = {
        category: it.category.name,
        name: it.name,
        cells: Object.fromEntries(branches.map((b) => [b.id, null])),
      };
      rows.set(key, row);
    }
    // A duplicate name inside one branch keeps its first copy: the cell stays unambiguous.
    if (row.cells[it.branchId] === null) {
      row.cells[it.branchId] = {
        itemId: it.id,
        isActive: it.isActive,
        price: Number(it.price),
      };
    }
  }
  return {
    branches,
    rows: [...rows.values()].sort(
      (a, b) =>
        a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
    ),
  };
}
