// Focus intent for the Kitchen Display. It lives outside React so it survives
// a ticket card unmounting and remounting in another status column: a plain
// ref/state on the card would be lost with it.
//
// The caller marks the intent in the click handler, BEFORE calling mutate —
// React Query skips per-call callbacks once the component that called mutate
// has unmounted, which is exactly what happens on a status change. The new
// card consumes the intent in an effect keyed on (ticket.id, ticket.status).

const pending = new Set<string>();

/** Remember that focus should return to this ticket's next-status button. */
export function markFocusPending(id: string): void {
  pending.add(id);
}

/** The update failed: no remount will happen, so do not restore focus later. */
export function clearFocusPending(id: string): void {
  pending.delete(id);
}

/** Consume the intent once. Returns true only for the first caller. */
export function consumeFocusPending(id: string): boolean {
  if (!pending.has(id)) return false;
  pending.delete(id);
  return true;
}
