import { combineAllergenSummaries, type AllergenSummary } from "@nodedr-restaurant/types";

// Pure basket logic for the self-service kiosk. No React, no imports, so it is
// unit-testable with `node --test`. Money here is PREVIEW ONLY: the server
// recomputes every price, modifier and tax figure and is authoritative (see
// backend orders/pricing.ts, which these two helpers mirror). The kiosk
// confirmation always shows the server's totals, never these.

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Mirrors backend toEffectiveInclusiveUnitPrice: EXCLUSIVE menus gross up. */
export function toInclusiveUnitPrice(
  rawUnitPrice: number,
  taxRatePercent: number,
  taxMode: "INCLUSIVE" | "EXCLUSIVE",
): number {
  if (taxMode === "EXCLUSIVE" && taxRatePercent > 0) {
    return round2(rawUnitPrice * (1 + taxRatePercent / 100));
  }
  return round2(rawUnitPrice);
}

export interface BasketLine {
  allergenInformation?: AllergenSummary;
  /** item id + sorted modifier ids (+ weight): same item, same options => same line */
  key: string;
  menuItemId: string;
  name: string;
  modifierIds: string[];
  modifierLabel: string;
  unitPrice: number;
  quantity: number;
  /** Recorded net grams for sell-by-weight lines (quantity always 1). */
  weightGrams?: number;
  grossWeightGrams?: number;
  tareWeightGrams?: number;
  comboSelections?: { componentItemId: string; quantity: number }[];
}

export const MAX_LINE_QUANTITY = 20;
export const MAX_LINES = 50;

export function lineKey(
  menuItemId: string,
  modifierIds: string[],
  weight?: { weightGrams?: number; grossWeightGrams?: number; tareWeightGrams?: number },
  comboSelections?: { componentItemId: string; quantity: number }[],
): string {
  const picks = comboSelections?.length
    ? `:${[...comboSelections]
        .sort((a, b) => a.componentItemId.localeCompare(b.componentItemId))
        .map((s) => `${s.componentItemId}x${s.quantity}`)
        .join(",")}`
    : "";
  return `${menuItemId}:${[...modifierIds].sort().join(",")}${picks}:${weight?.weightGrams ?? ""}:${weight?.grossWeightGrams ?? ""}:${weight?.tareWeightGrams ?? ""}`;
}

export function addToBasket(
  basket: BasketLine[],
  line: Omit<BasketLine, "key" | "quantity">,
): BasketLine[] {
  const baseKey = lineKey(line.menuItemId, line.modifierIds, line, line.comboSelections);
  // Weighed lines never merge into a quantity: each weighing is its own
  // line (the server only accepts quantity 1 for them). Repeated identical
  // weighings must still get distinct keys, otherwise changeQuantity /
  // removeLine (which match by key) would hit every identical line at once.
  // lineKey() stays deterministic for the base; duplicates get `#<n>` where
  // n is the count of existing lines sharing the base key.
  let key = baseKey;
  if (line.weightGrams != null) {
    const sharing = basket.filter(
      (l) => l.key === baseKey || l.key.startsWith(`${baseKey}#`),
    ).length;
    if (sharing > 0) {
      let suffix = sharing;
      key = `${baseKey}#${suffix}`;
      while (basket.some((l) => l.key === key)) {
        suffix += 1;
        key = `${baseKey}#${suffix}`;
      }
    }
  }
  const existing = line.weightGrams
    ? undefined
    : basket.find((l) => l.key === key);
  if (existing) {
    return basket.map((l) =>
      l.key === key ? { ...l, quantity: Math.min(l.quantity + 1, MAX_LINE_QUANTITY) } : l,
    );
  }
  if (basket.length >= MAX_LINES) return basket;
  return [...basket, { ...line, key, quantity: 1 }];
}

/** Change a line by delta; reaching 0 removes it. Unknown keys are ignored. */
export function changeQuantity(basket: BasketLine[], key: string, delta: number): BasketLine[] {
  // Weighed lines are quantity-1 by construction: the server rejects
  // quantity > 1 for them, so incrementing one must be a no-op. (To add
  // more of the same item, weigh another line.)
  if (
    delta > 0 &&
    basket.some((l) => l.key === key && l.weightGrams != null)
  ) {
    return basket;
  }
  return basket
    .map((l) =>
      l.key === key ? { ...l, quantity: Math.min(l.quantity + delta, MAX_LINE_QUANTITY) } : l,
    )
    .filter((l) => l.quantity > 0);
}

export function removeLine(basket: BasketLine[], key: string): BasketLine[] {
  return basket.filter((l) => l.key !== key);
}

export function removeItems(basket: BasketLine[], menuItemIds: string[]): BasketLine[] {
  const gone = new Set(menuItemIds);
  return basket.filter((l) => !gone.has(l.menuItemId));
}

export function basketCount(basket: BasketLine[]): number {
  return basket.reduce((sum, l) => sum + l.quantity, 0);
}

export function basketTotal(basket: BasketLine[]): number {
  return round2(basket.reduce((sum, l) => sum + round2(l.unitPrice * l.quantity), 0));
}

export function toOrderItems(basket: BasketLine[]) {
  return basket.map((l) => ({
    menuItemId: l.menuItemId,
    quantity: l.quantity,
    modifierIds: l.modifierIds,
    ...(l.weightGrams
      ? {
          weightGrams: l.weightGrams,
          ...(l.grossWeightGrams != null
            ? { grossWeightGrams: l.grossWeightGrams, tareWeightGrams: l.tareWeightGrams ?? 0 }
            : {}),
        }
      : {}),
    ...(l.comboSelections?.length ? { comboSelections: l.comboSelections } : {}),
  }));
}

/** Re-project evidence only. Preserve the basket's prices and checkout retry identity. */
export function withCurrentBasketAllergens<T extends { id: string; allergenInformation?: AllergenSummary; modifierGroups: { modifierGroup: { modifiers: { id: string; allergenInformation?: AllergenSummary }[] } }[] }>(basket: BasketLine[], items: T[]): BasketLine[] {
  return basket.map(line => {
    const item = items.find(i => i.id === line.menuItemId);
    const modifiers = item?.modifierGroups.flatMap(g => g.modifierGroup.modifiers) ?? [];
    return { ...line, allergenInformation: item
      ? combineAllergenSummaries([item.allergenInformation, ...line.modifierIds.map(id => modifiers.find(m => m.id === id)?.allergenInformation)])
      : combineAllergenSummaries([line.allergenInformation, undefined]) };
  });
}
