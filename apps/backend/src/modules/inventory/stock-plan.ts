// Pure planning for "what inventory does selling these lines move?". No
// database access, so every rule is unit-testable: recipe vs direct tracking,
// untracked items, combo expansion and unmapped (misconfigured) items.

export type InventoryTrackingMode = 'NONE' | 'RECIPE' | 'DIRECT';

export interface PlanItem {
  id: string;
  name: string;
  isCombo: boolean;
  // Sell-by-weight items carry recorded grams per line; their configured
  // quantities (DIRECT per-sale and RECIPE lines) are read as PER KILOGRAM
  // and scaled by grams/1000. Non-weighed lines are unaffected.
  soldByWeight?: boolean;
  // Choice combos (comboMaxSelect > 0): quantities come from the buyer's
  // recorded picks, never from the configured component list.
  comboMaxSelect?: number | null;
  tracking: InventoryTrackingMode;
  stockIngredientId: string | null;
  stockQuantityPerSale: number;
  recipe: { ingredientId: string; quantity: number }[];
}

export interface PlanCombo {
  comboItemId: string;
  componentItemId: string;
  quantity: number;
}

export type SkipReason = 'NO_RECIPE' | 'NO_STOCK_ITEM' | 'UNKNOWN_ITEM';

export interface StockPlan {
  /** ingredientId -> total quantity (ingredient units) to move for the lines. */
  needs: Map<string, number>;
  /** Tracked items that could not be mapped to stock: surfaced, never silent. */
  skipped: { menuItemId: string; name: string; reason: SkipReason }[];
}

const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

export function planStockUsage(
  lines: {
    menuItemId: string;
    quantity: number;
    // Total recorded grams for this line (weighed lines only).
    weightGrams?: number | null;
    // Choice-combo picks frozen on the line; when present they expand
    // instead of the combo's fixed recipe quantities. expandedComponents
    // is the leaf expansion frozen at sale time for one unit of the pick:
    // when present it is authoritative (later combo edits must not change
    // what a past sale consumed or a return restores).
    comboSelections?: {
      componentItemId: string;
      quantity: number;
      expandedComponents?: { menuItemId: string; quantity: number }[] | null;
    }[];
  }[],
  items: ReadonlyMap<string, PlanItem>,
  combos: readonly PlanCombo[],
): StockPlan {
  const componentsByCombo = new Map<string, PlanCombo[]>();
  for (const c of combos) {
    const list = componentsByCombo.get(c.comboItemId) ?? [];
    list.push(c);
    componentsByCombo.set(c.comboItemId, list);
  }

  // Effective units sold per leaf item (combos expanded into components).
  const units = new Map<string, number>();
  const add = (id: string, q: number) =>
    units.set(id, (units.get(id) ?? 0) + q);
  // Recorded grams per leaf item (weighed lines only; combos cannot be
  // weighed, so grams only ever attach to direct leaf lines).
  const gramsByItem = new Map<string, number>();
  // Expand combos into leaf units, recursively: a component may itself
  // be a combo, in which case its fixed recipe quantities apply (frozen
  // picks only exist at the top level a buyer ordered). `seen` guards
  // against component cycles a bad edit could create (A -> B -> A); a
  // cycling component falls back to a leaf unit for the pass below.
  const expand = (id: string, qty: number, seen: ReadonlySet<string>) => {
    const it = items.get(id);
    // Nested choice combos are leaves here: picks only exist at the top
    // level a buyer ordered, so expanding a nested choice combo's
    // configured alternatives would deduct components nobody chose.
    // Nested fixed combos still expand recursively.
    if (
      it?.isCombo &&
      !(it.comboMaxSelect && it.comboMaxSelect > 0) &&
      !seen.has(id)
    ) {
      const comps = componentsByCombo.get(id) ?? [];
      if (comps.length) {
        const next = new Set(seen).add(id);
        for (const c of comps)
          expand(c.componentItemId, c.quantity * qty, next);
        return;
      }
    }
    add(id, qty);
  };
  for (const line of lines) {
    if (line.quantity <= 0) continue;
    const item = items.get(line.menuItemId);
    // Frozen picks on the line are the source of truth: expand them even
    // if the combo has since been edited or retired (isCombo now false).
    if (line.comboSelections?.length) {
      const seen = new Set([line.menuItemId]);
      for (const sel of line.comboSelections) {
        if (sel.expandedComponents?.length) {
          // Frozen at sale time: use it verbatim, no recursion.
          for (const leaf of sel.expandedComponents) {
            add(leaf.menuItemId, leaf.quantity * sel.quantity * line.quantity);
          }
        } else {
          expand(sel.componentItemId, sel.quantity * line.quantity, seen);
        }
      }
    } else if (item?.isCombo) {
      // Fixed-recipe combo: expand the configured components. A choice
      // combo with no recorded picks served none of its configured
      // alternatives, so it deducts nothing — and must not fall through
      // to counting the combo item itself as a leaf unit either.
      if (!(item.comboMaxSelect && item.comboMaxSelect > 0)) {
        expand(line.menuItemId, line.quantity, new Set());
      }
    } else {
      add(line.menuItemId, line.quantity);
      if (line.weightGrams) {
        gramsByItem.set(
          line.menuItemId,
          (gramsByItem.get(line.menuItemId) ?? 0) + line.weightGrams,
        );
      }
    }
  }

  const needs = new Map<string, number>();
  const skipped: StockPlan['skipped'] = [];
  const need = (ingredientId: string, q: number) =>
    needs.set(ingredientId, r3((needs.get(ingredientId) ?? 0) + q));

  for (const [id, sold] of units) {
    const item = items.get(id);
    if (!item) {
      skipped.push({ menuItemId: id, name: id, reason: 'UNKNOWN_ITEM' });
      continue;
    }
    if (item.tracking === 'NONE') continue;
    // Weighed lines scale by recorded grams (configured quantities are
    // per kilogram); everything else keeps the per-unit behaviour.
    const grams = gramsByItem.get(id) ?? 0;
    const effective = item.soldByWeight && grams > 0 ? grams / 1000 : sold;
    if (item.tracking === 'DIRECT') {
      if (!item.stockIngredientId || item.stockQuantityPerSale <= 0) {
        skipped.push({
          menuItemId: id,
          name: item.name,
          reason: 'NO_STOCK_ITEM',
        });
        continue;
      }
      need(item.stockIngredientId, item.stockQuantityPerSale * effective);
      continue;
    }
    if (item.recipe.length === 0) {
      skipped.push({ menuItemId: id, name: item.name, reason: 'NO_RECIPE' });
      continue;
    }
    for (const line of item.recipe)
      need(line.ingredientId, line.quantity * effective);
  }
  return { needs, skipped };
}
