// Pure helpers for the Live tables board's screen-reader announcements.
// Kept here (rather than in the hook) so they can be unit-tested without
// React. See hooks/use-table-announcements.ts for the live wiring.
//
// The board is an 8 s polling feed (hooks/use-nfc.ts); marking it live would
// re-announce every card on each poll. Only transitions that matter to a
// person are announced: a table entering or leaving the two "someone must
// act" states (money expected / needs attention), deduplicated by
// (table id, state) so a refetch cannot repeat them.

export type TranslateLike = (key: string, vars?: Record<string, string | number>) => string;

export interface AttentionRow {
  id: string;
  number: string;
  name?: string | null;
  state: string;
}

export interface AttentionChange {
  table: AttentionRow;
  from: string;
  to: string;
}

/** States that ask a person to do something. Everything else is routine progress. */
const ATTENTION_STATES = new Set(["PAYMENT_PENDING", "ATTENTION_REQUIRED"]);

/**
 * Compare the previous per-table state map with the polled rows.
 * Returns the attention-relevant transitions and the map to remember next poll.
 * The initial population is not a transition (from === undefined), so opening
 * the board announces nothing.
 */
export function attentionChanges(
  seen: ReadonlyMap<string, string>,
  rows: readonly AttentionRow[],
): { changes: AttentionChange[]; next: Map<string, string> } {
  const next = new Map(seen);
  const changes: AttentionChange[] = [];
  for (const row of rows) {
    const from = seen.get(row.id);
    next.set(row.id, row.state);
    if (from === undefined || from === row.state) continue;
    if (!ATTENTION_STATES.has(from) && !ATTENTION_STATES.has(row.state)) continue;
    changes.push({ table: row, from, to: row.state });
  }
  return { changes, next };
}

/** One concise message for a table's attention transition. */
export function formatAttentionAnnouncement(change: AttentionChange, t: TranslateLike): string {
  // The message keys already say "Table", so fall back to the bare number
  // rather than a pre-labelled name ("Table A") that would read twice.
  const name = change.table.name?.trim() || change.table.number;
  if (change.to === "ATTENTION_REQUIRED") return t("Table {name}: needs attention", { name });
  if (change.to === "PAYMENT_PENDING") return t("Table {name}: payment pending", { name });
  return t("Table {name}: attention cleared", { name });
}
