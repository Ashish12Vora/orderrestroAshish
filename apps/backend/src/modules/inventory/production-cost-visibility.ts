// Batch cost, margin and the additional-cost breakdown are manager figures.
// The stock journal already gates them behind `production.report` (hideCost()
// for journal entries, `costPerUnit` in production/items), but the stored
// production entries were returned with every costing column to anyone who may
// merely record a batch — so a cook saw ingredient cost and unit margin.
//
// Recording a batch needs none of these numbers: the cook types what was used
// and produced, the server freezes the cost when the batch is posted. So the
// stored figures are stripped unless the caller may see production reports.
//
// Live entry previews (manufacturing/preview, production/preview,
// production/voucher-preview) are deliberately NOT passed through here: those
// return the numbers the person is actively entering for the batch in front of
// them, and removing them would make a costed batch impossible to record.
// Whether costed batches should be a manager-only workflow is a product
// decision, not something to change silently here.

type CostBearing = {
  ingredientCost?: unknown;
  additionalCost?: unknown;
  totalCost?: unknown;
  unitCost?: unknown;
  costs?: unknown;
  lines?: { unitRate?: unknown; lineCost?: unknown; [k: string]: unknown }[];
  [k: string]: unknown;
};

/** Return `entry` unchanged when the caller may see costs, else with every
 *  costing figure nulled. Purely functional so it can be unit-tested. */
export function hideProductionCost<T extends CostBearing>(
  entry: T,
  canSeeCost: boolean,
): T {
  if (canSeeCost) return entry;
  return {
    ...entry,
    ingredientCost: null,
    additionalCost: null,
    totalCost: null,
    unitCost: null,
    ...(Array.isArray(entry.costs) ? { costs: [] } : {}),
    ...(Array.isArray(entry.lines)
      ? {
          lines: entry.lines.map((l) => ({
            ...l,
            unitRate: null,
            lineCost: null,
            // OUTPUT lines additionally carry the per-unit figures written by
            // production.service when costing a batch. Hiding only unitRate
            // and lineCost still leaked the unit cost itself.
            allocatedCost: null,
            goodUnitCost: null,
          })),
        }
      : {}),
  };
}

/** Apply hideProductionCost to a list, e.g. a report's `entries`. */
export function hideProductionCosts<T extends CostBearing>(
  entries: T[],
  canSeeCost: boolean,
): T[] {
  return entries.map((e) => hideProductionCost(e, canSeeCost));
}
