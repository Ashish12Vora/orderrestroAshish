"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import { ApiError } from "@/lib/api";
import { AlertTriangle, CloudOff, Flame, Globe, Printer, Star, Timer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContactDetailsDialog } from "@/components/contact-details-dialog";
import { ReasonDialog } from "@/components/orders/reason-dialog";
import { useCallBuzzer } from "@/hooks/use-paging";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import {
  HOLD_STATUS,
  NEXT_STATUS,
  useRejectKot,
  useReprintKot,
  useSetKotPriority,
  useUpdateKotStatus,
  type KotTicket,
} from "@/hooks/use-kds";
import { cn } from "@/lib/utils";
import { clearFocusPending, consumeFocusPending, markFocusPending } from "@/lib/kds-focus";

const STATUS_LABEL: Record<string, string> = {
  NEW: "Accept",
  HELD: "Fire",
  ACCEPTED: "Start preparing",
  PREPARING: "Mark ready",
  READY: "Mark served",
};

const REJECT_REASONS = ["Out of stock", "Item unavailable", "Kitchen too busy", "Equipment problem"];

// A ticket this young is new enough to draw the eye (and it stops on its own).
const FRESH_MINUTES = 2;

function useElapsedMinutes(createdAt: string) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const compute = () =>
      setElapsed(Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000)));
    compute();
    const id = setInterval(compute, 30_000);
    return () => clearInterval(id);
  }, [createdAt]);
  return elapsed;
}

function customerDisplayName(order: KotTicket["order"]) {
  return order.customer?.name || order.guestName || null;
}

function customerPhone(order: KotTicket["order"]) {
  return order.customer?.phone || null;
}

export function TicketCard({ ticket, branchId, fastFlow = false }: { ticket: KotTicket; branchId: string | null; fastFlow?: boolean }) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const elapsed = useElapsedMinutes(ticket.createdAt);
  const updateStatus = useUpdateKotStatus(branchId);
  const setPriority = useSetKotPriority(branchId);
  const reprint = useReprintKot(branchId);
  const { note, clear: clearNote, toast } = useNoteToast();
  // Fast kitchen flow (branch opt-in): a NEW/HELD ticket's main action jumps
  // straight to PREPARING ("Start cooking") instead of ACCEPTED first. The
  // server only allows the jump when the branch flag is on; the strict flow
  // below is unchanged when it is off.
  const fastTarget =
    fastFlow && (ticket.status === "NEW" || ticket.status === "HELD") ? ("PREPARING" as const) : undefined;
  const nextStatus = fastTarget ?? NEXT_STATUS[ticket.status];
  const isLate = elapsed >= 15;
  const isFresh = ticket.status === "NEW" && elapsed < FRESH_MINUTES;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const reject = useRejectKot(branchId);
  const callBuzzer = useCallBuzzer(branchId);
  const { data: me } = useCurrentUser();
  // Status changes move the card between columns, so it can remount. A ref
  // alone would be lost on remount; the pending-focus set survives it. An
  // effect keyed on the ticket's status focuses the next button once it lands.
  const nextStatusRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (nextStatusRef.current && consumeFocusPending(ticket.id)) {
      nextStatusRef.current.focus();
    }
  }, [ticket.id, ticket.status]);
  // Rejecting before cooking starts is for anyone on the kitchen screen; food
  // already on the stove is a manager's call (the server enforces the same).
  const started = ticket.status === "PREPARING";
  const canReject =
    (ticket.status === "NEW" || ticket.status === "HELD" || ticket.status === "ACCEPTED" || started) &&
    (!started || hasPermission(me?.user, "orders.cancel"));
  // Holding is an explicit, separate action (never the default advance step),
  // offered only where the state machine allows it. The `kds.manage`
  // permission gates the status endpoint server-side; hide it here for roles
  // that cannot use it so the button is not a dead end.
  const holdStatus = HOLD_STATUS[ticket.status];
  const canHold = !!holdStatus && hasPermission(me?.user, "kds.manage");

  return (
    <Card
      data-ticket-id={ticket.id}
      className={cn(
        "flex shrink-0 flex-col gap-3 p-4",
        (isLate || ticket.isPriority) && "border-warning/50 ring-1 ring-warning/30",
        isFresh && "border-primary ring-2 ring-primary/40 motion-safe:animate-pulse",
      )}
    >
      <StatusNote note={note} onClear={clearNote} />
      <ReasonDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title={t("Reject ticket for order #{orderNumber}?", { orderNumber: ticket.order.orderNumber })}
        description={
          ticket.order.table
            ? t("Table {number} will be told the kitchen cannot make this. The ticket stays on record with your name and reason.", { number: ticket.order.table.number })
            : t("The guest will be told the kitchen cannot make this. The ticket stays on record with your name and reason.")
        }
        warning={started ? t("This ticket is already being prepared. Rejecting it means the food in progress is wasted.") : undefined}
        reasons={REJECT_REASONS.map((reason) => t(reason))}
        confirmLabel={t("Reject ticket")}
        keepLabel={t("Keep ticket")}
        onSubmit={(reason) =>
          reject.mutateAsync({ id: ticket.id, reason, confirmStarted: started ? true : undefined })
        }
      />
      <ContactDetailsDialog
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        title={t("Order #{orderNumber}", { orderNumber: ticket.order.orderNumber })}
        name={customerDisplayName(ticket.order)}
        subtitle={ticket.order.table ? t("Table {number}", { number: ticket.order.table.number }) : fmt.code(ticket.order.type)}
        phone={customerPhone(ticket.order)}
        waMessage={t("Hi {name}, this is regarding your order #{orderNumber}.", { name: customerDisplayName(ticket.order) ?? "", orderNumber: ticket.order.orderNumber })}
      />
      <button
        type="button"
        onClick={() => setDetailsOpen(true)}
        className="flex items-center justify-between rounded-md text-left transition hover:opacity-80"
        title={t("View customer details")}
      >
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            #{ticket.order.orderNumber}
            {ticket.isPriority && <Star className="h-3.5 w-3.5 fill-warning text-warning" />}
            {ticket.order.channel === "ONLINE" && (
              <Globe className="h-3.5 w-3.5 text-muted-foreground" aria-label={t("Online order")} />
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {ticket.order.table ? t("Table {number}", { number: ticket.order.table.number }) : fmt.code(ticket.order.type)}
            {ticket.station && ` · ${ticket.station.name}`}
            {ticket.courseNameSnapshot && ` · ${ticket.courseNameSnapshot}`}
            {customerDisplayName(ticket.order) && ` · ${customerDisplayName(ticket.order)}`}
          </p>
        </div>
        <div
          className={cn(
            "flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium tabular-nums",
            isLate ? "bg-warning/15 text-warning" : "bg-secondary text-muted-foreground",
          )}
        >
          <Timer className="h-3 w-3" />
          {elapsed}m
        </div>
      </button>

      {ticket.savedOnPhone && (
        <p className="flex items-center gap-1.5 text-xs text-warning">
          <CloudOff className="h-3 w-3" aria-hidden /> {t("Saved on this phone - will be sent when the connection is back")}
        </p>
      )}

      {ticket.order.notes && (
        <p className="flex items-start gap-1 rounded-lg bg-warning/10 px-2 py-1.5 text-xs text-warning">
          <Flame className="mt-0.5 h-3 w-3 shrink-0" /> {ticket.order.notes}
        </p>
      )}

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        {ticket.items.map((item) => (
          <div key={item.id} className="text-sm">
            <p className="font-medium text-foreground">
              {item.orderItem.quantity}× {item.orderItem.nameSnapshot}
            </p>
            {item.orderItem.allergyNote ? (
              <p className="flex items-center gap-1 text-xs font-semibold text-destructive">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {item.orderItem.seatNumber != null
                  ? t("ALLERGY — Seat {seat}: {note} — please confirm with server", { seat: item.orderItem.seatNumber, note: item.orderItem.allergyNote })
                  : t("ALLERGY: {note} — please confirm with server", { note: item.orderItem.allergyNote })}
              </p>
            ) : item.orderItem.seatNumber != null ? (
              <p className="text-xs text-muted-foreground">{t("Seat {number}", { number: item.orderItem.seatNumber })}</p>
            ) : null}
            {item.orderItem.modifiers.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {item.orderItem.modifiers.map((m) => m.nameSnapshot).join(", ")}
              </p>
            )}
            {(item.orderItem.comboComponents?.length ?? 0) > 0 && (
              <p className="text-xs text-muted-foreground">
                {item.orderItem.comboComponents!.map((c) => `${c.quantity * item.orderItem.quantity}× ${c.nameSnapshot}`).join(", ")}
              </p>
            )}
            {item.orderItem.kitchenNote && (
              <p className="flex items-center gap-1 text-xs text-warning">
                <Flame className="h-3 w-3" /> {item.orderItem.kitchenNote}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        {ticket.status === "READY" && ticket.order.table && (
          <Button
            size="sm"
            variant="outline"
            disabled={callBuzzer.isPending}
            onClick={() =>
              callBuzzer.mutate(
                { orderId: ticket.orderId },
                {
                  onSuccess: (r) =>
                    r.call.state === "FAILED"
                      ? toast.error(t("The buzzer could not be reached ({value}). Call the guest by name.", { value: r.call.error ?? t("no answer") }))
                      : r.deviceOnline === false
                        ? toast.error(t("The buzzer looks offline. The call is queued; call the guest by name too."))
                        : toast.success(r.duplicate ? t("Already paging this table") : t("Paging table {number}", { number: (ticket.order.table?.number) ?? "" })),
                  onError: (e) => toast.error(e instanceof Error ? e.message : t("Could not page the table")),
                },
              )
            }
          >
            {t("Call buzzer")}
          </Button>
        )}
        {nextStatus && (
          <Button
            ref={nextStatusRef}
            className="h-12 w-full text-base"
            disabled={updateStatus.isPending}
            onClick={() => {
              // Set the intent before mutate: React Query skips per-call
              // callbacks once the calling component unmounts, and the card
              // remounts when its status moves it to another column.
              markFocusPending(ticket.id);
              updateStatus.mutate(
                { id: ticket.id, status: nextStatus },
                {
                  onError: (err) => {
                    // The status did not change, so nothing will move and the
                    // effect must not steal focus on a later update.
                    clearFocusPending(ticket.id);
                    toast.error(
                      err instanceof ApiError
                        ? err.message
                        : t("Could not update the ticket. Check the connection and try again."),
                    );
                  },
                  onSuccess: (res) => {
                    if (res === null)
                      toast.success(
                        t("Saved on this phone - it will be sent when the connection is back"),
                      );
                  },
                },
              );
            }}
          >
            {updateStatus.isPending
              ? t("Updating…")
              : fastTarget
                ? t("Start cooking")
                : fmt.label(STATUS_LABEL[ticket.status])}
          </Button>
        )}
        {canHold && (
          <Button
            variant="outline"
            className="h-11 w-full"
            disabled={updateStatus.isPending}
            onClick={() => {
              markFocusPending(ticket.id);
              updateStatus.mutate(
                { id: ticket.id, status: holdStatus },
                {
                  onError: (err) => {
                    clearFocusPending(ticket.id);
                    toast.error(
                      err instanceof ApiError
                        ? err.message
                        : t("Could not update the ticket. Check the connection and try again."),
                    );
                  },
                },
              );
            }}
          >
            {t("Hold ticket")}
          </Button>
        )}
        <div className="flex items-center gap-2">
        {canReject && (
          <Button
            variant="destructive"
            className="h-12 min-w-0 flex-1 px-4"
            onClick={() => setRejectOpen(true)}
            aria-label={t("Reject ticket for order {orderNumber}", { orderNumber: ticket.order.orderNumber })}
          >
            <X className="h-5 w-5" aria-hidden />
            {t("Reject")}
          </Button>
        )}
        <Button
          variant="outline"
          size="icon"
          className="h-12 w-12 shrink-0"
          title={ticket.isPriority ? t("Unmark priority") : t("Mark priority")}
          aria-label={ticket.isPriority ? t("Unmark priority") : t("Mark priority")}
          disabled={setPriority.isPending}
          onClick={() =>
            setPriority.mutate({ id: ticket.id, isPriority: !ticket.isPriority })
          }
        >
          <Star className={cn("h-5 w-5", ticket.isPriority && "fill-warning text-warning")} />
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="h-12 w-12 shrink-0"
          title={ticket.printedCount > 0 ? t("Reprint ticket (marked REPRINT)") : t("Print ticket")}
          aria-label={ticket.printedCount > 0 ? t("Reprint ticket") : t("Print ticket")}
          disabled={reprint.isPending}
          onClick={() =>
            reprint.mutate(
              { id: ticket.id, reprint: ticket.printedCount > 0 },
              {
                onSuccess: () =>
                  toast.success(
                    ticket.printedCount > 0 ? t("Reprint sent to the kitchen printer") : t("Ticket sent to the kitchen printer"),
                  ),
                onError: (err) =>
                  toast.error(
                    err instanceof ApiError ? err.message : t("Could not reach the server - printing needs the connection"),
                  ),
              },
            )
          }
        >
          <Printer className="h-5 w-5" />
        </Button>
        </div>
      </div>
    </Card>
  );
}
