/** Quantity picks on a choice-combo line (component menu item + count). */
export interface ComboSelection {
  componentItemId: string;
  quantity: number;
}

export interface CartLine {
  key: string;
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  modifierIds: string[];
  modifierLabel?: string;
  comboSelections?: ComboSelection[];
  portion?: Portion;
  // Weighed lines: grams weighed at the till. Quantity stays 1 and
  // unitPrice is the weighed charge (server recomputes authoritatively).
  weightGrams?: number;
  courseId?: string;
  courseName?: string;
  // Per-diner assignment (#203): seat + staff allergy note for this line.
  seatNumber?: number;
  allergyNote?: string;
  // Per-line kitchen note (schema max 200 server-side); printed on the KOT.
  kitchenNote?: string;
  grossWeightGrams?: number;
  tareWeightGrams?: number;
}

/** Gross/tare capture for a weighed line; net = gross - tare. */
export interface Weighing {
  grossWeightGrams: number;
  tareWeightGrams: number;
}

export type PortionKind = "HALF" | "FULL" | "CUSTOM";

/** Per-diner assignment picked in the modifier dialog (#203). */
export interface DinerAssignment {
  seatNumber?: number;
  allergyNote?: string;
}

export interface Portion {
  kind: PortionKind;
  // Only for CUSTOM: staff-typed label and unit price.
  customLabel?: string;
  customPrice?: number;
}

const PORTION_LABELS: Record<PortionKind, string> = { HALF: "Half", FULL: "Full", CUSTOM: "Custom" };

/** Portion names are UI copy. Menu item names and custom portion labels come from staff. */
export function cartLineName(line: CartLine, t: (key: string) => string = (key) => key): string {
  const { name, portion, weightGrams } = line;
  if (weightGrams != null) return `${name} (${weightGrams} g)`;
  if (!portion) return name;
  const label = portion.kind === "CUSTOM" && portion.customLabel
    ? portion.customLabel
    : t(PORTION_LABELS[portion.kind]);
  return `${name} (${label})`;
}

export function cartLineKey(menuItemId: string, modifierIds: string[], portion?: Portion, courseId?: string, weightGrams?: number, seatNumber?: number, allergyNote?: string, grossWeightGrams?: number, tareWeightGrams?: number, comboSelections?: ComboSelection[], kitchenNote?: string): string {
  const p = portion ? `${portion.kind}:${portion.customLabel ?? ""}:${portion.customPrice ?? ""}` : "";
  const w = weightGrams != null ? `w:${weightGrams}` : "";
  const g = grossWeightGrams != null ? `g:${grossWeightGrams}:${tareWeightGrams ?? 0}` : "";
  const c = comboSelections?.length
    ? `c:${[...comboSelections]
        .sort((a, b) => a.componentItemId.localeCompare(b.componentItemId))
        .map((s) => `${s.componentItemId}x${s.quantity}`)
        .join(",")}`
    : "";
  const kn = kitchenNote ? `::kn:${kitchenNote}` : "";
  return `${menuItemId}::${[...modifierIds].sort().join(",")}::${p}::${courseId ?? ""}::${w}::${seatNumber ?? ""}::${allergyNote ?? ""}::${g}::${c}${kn}`;
}
