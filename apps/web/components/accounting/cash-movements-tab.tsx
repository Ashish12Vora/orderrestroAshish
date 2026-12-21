"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import { useState } from "react";
import { ReasonDialog } from "@/components/orders/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { StatusNote, useStatusNote } from "@/components/ui/status-note";
import {
  useCashMovementActions,
  useCashMovements,
  type CashMovementReason,
} from "@/hooks/use-accounting";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const REASONS: CashMovementReason[] = ["FLOAT_TOPUP", "SAFE_DROP", "BANK_DEPOSIT", "TIP_PAYOUT", "OTHER"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const cents = (v: string) => Math.round(Number(v) * 100);

export function CashMovementsTab({ branchId }: { branchId: string | null }) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const today = iso(new Date());
  const [from] = useState(() => iso(new Date(Date.now() - 30 * 86_400_000)));
  const { data: rows } = useCashMovements(branchId, from, today);
  const { record, cancel } = useCashMovementActions(branchId);
  const { note, show, clear } = useStatusNote();
  const [f, setF] = useState({
    businessDate: today,
    direction: "OUT" as "IN" | "OUT",
    amount: "",
    reason: "SAFE_DROP" as CashMovementReason,
    note: "",
  });
  const [cancelling, setCancelling] = useState<string | null>(null);
  const label = (r: CashMovementReason) =>
    ({
      FLOAT_TOPUP: t("Change added to the till"),
      SAFE_DROP: t("Cash moved to the safe"),
      BANK_DEPOSIT: t("Bank deposit"),
      TIP_PAYOUT: t("Tips paid out"),
      OTHER: t("Other"),
    })[r];
  const valid = Number(f.amount) > 0 && cents(f.amount) / 100 === Number(f.amount);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {t("Cash put into or taken out of the till that is not a sale or an expense. It changes the cash expected at day close.")}
      </p>
      <form
        className="grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return show("error", t("Enter an amount with at most two decimals"));
          record.mutate(
            { ...f, amount: Number(f.amount), note: f.note.trim() || undefined },
            {
              onSuccess: () => {
                show("success", t("Cash entry saved."));
                setF({ ...f, amount: "", note: "" });
              },
              onError: (err) => show("error", errMsg(err, t("Something went wrong"))),
            },
          );
        }}
      >
        <Input aria-label={t("Date")} type="date" value={f.businessDate} onChange={(e) => setF({ ...f, businessDate: e.target.value })} />
        <div className="flex gap-1" role="group" aria-label={t("Direction")}>
          {(["OUT", "IN"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={f.direction === d}
              onClick={() => setF({ ...f, direction: d })}
              className={cn(
                "flex-1 rounded-md border px-2 py-1.5 text-sm",
                f.direction === d ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-secondary",
              )}
            >
              {d === "IN" ? t("Cash in") : t("Cash out")}
            </button>
          ))}
        </div>
        <Input aria-label={t("Amount")} inputMode="decimal" placeholder={t("Amount")} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <select
          aria-label={t("Reason")}
          className="min-w-0 rounded-md border border-input bg-background px-2 text-sm"
          value={f.reason}
          onChange={(e) => setF({ ...f, reason: e.target.value as CashMovementReason })}
        >
          {REASONS.map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
        <Input aria-label={t("Note (optional)")} placeholder={t("Note (optional)")} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <Button type="submit" disabled={record.isPending || !f.amount}>
          {t("Save")}
        </Button>
      </form>
      <StatusNote note={note} onClear={clear} />
      <ReasonDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={t("Cancel this cash entry?")}
        description={t("The entry stays in the list, marked cancelled, and no longer counts toward the till.")}
        reasons={["Typed the wrong amount", "Entered twice", "Wrong direction"].map((r) => t(r))}
        confirmLabel={t("Cancel entry")}
        keepLabel={t("Keep it")}
        onSubmit={(reason) => cancel.mutateAsync({ id: cancelling as string, reason }).then(() => setCancelling(null))}
      />
      <Card className="flex flex-col divide-y divide-border p-2">
        {rows && rows.length > 0 ? (
          rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
              <div className={cn("min-w-0", r.voidedAt && "text-muted-foreground line-through")}>
                <span className="font-medium">{fmt.day(r.businessDate)}</span>
                <span className="ml-2">{label(r.reason)}</span>
                {r.note && <span className="ml-2 text-muted-foreground">{r.note}</span>}
              </div>
              <div className="flex items-center gap-3">
                {r.voidedAt && <Badge variant="outline">{t("Cancelled")}</Badge>}
                <span className={cn("tabular-nums", r.voidedAt && "line-through")}>
                  {r.direction === "IN" ? "+ " : "− "}
                  {fmt.currency(Number(r.amount))}
                </span>
                {!r.voidedAt && (
                  <Button size="sm" variant="ghost" onClick={() => setCancelling(r.id)}>
                    {t("Cancel")}
                  </Button>
                )}
              </div>
            </div>
          ))
        ) : (
          <p className="p-6 text-center text-sm text-muted-foreground">{t("No cash entries in the last 30 days.")}</p>
        )}
      </Card>
    </div>
  );
}
