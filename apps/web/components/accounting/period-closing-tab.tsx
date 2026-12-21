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
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import { usePeriodActions, usePeriodClosings, usePeriodPreview } from "@/hooks/use-accounting";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Last full month, as YYYY-MM. */
function lastMonth(): string {
  const d = new Date();
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return m.toISOString().slice(0, 7);
}

export function PeriodClosingTab({ branchId }: { branchId: string | null }) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const { data: me } = useCurrentUser();
  const canClose = hasPermission(me?.user, "accounting.close");
  const [kind, setKind] = useState<"MONTH" | "YEAR">("MONTH");
  const [month, setMonth] = useState(lastMonth);
  const [year, setYear] = useState(() => String(new Date().getUTCFullYear() - 1));
  const [noteText, setNoteText] = useState("");
  const periodStart = kind === "MONTH" ? `${month}-01` : /^\d{4}$/.test(year) ? `${year}-01-01` : "";
  const preview = usePeriodPreview(branchId, kind, periodStart);
  const { data: closings } = usePeriodClosings(branchId);
  const { close, reopen } = usePeriodActions(branchId);
  const { note, show, clear } = useStatusNote();
  const [reopening, setReopening] = useState<string | null>(null);
  const pl = preview.data?.snapshot.profitAndLoss;
  const alreadyClosed = closings?.some((c) => c.kind === kind && c.periodStart.slice(0, 10) === periodStart && c.status === "LOCKED");
  const rangeText = (start: string, end: string) => `${fmt.day(start)} – ${fmt.day(end)}`;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {t("Closing a month or a year signs off its books. Expenses, cash closings and cash entries dated inside it can no longer be added, changed or removed until it is reopened.")}
      </p>
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-1" role="group" aria-label={t("Period")}>
            {(["MONTH", "YEAR"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-sm",
                  kind === k ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-secondary",
                )}
              >
                {k === "MONTH" ? t("Month") : t("Year")}
              </button>
            ))}
          </div>
          {kind === "MONTH" ? (
            <Input aria-label={t("Month")} type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
          ) : (
            <Input aria-label={t("Year")} inputMode="numeric" className="w-28" maxLength={4} value={year} onChange={(e) => setYear(e.target.value)} />
          )}
        </div>

        {preview.isError && (
          <p role="alert" className="text-sm text-destructive">
            {errMsg(preview.error, t("Something went wrong"))}
          </p>
        )}
        {preview.data && pl && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{rangeText(preview.data.start, preview.data.end)}</p>
            <PeriodRow label={t("Net sales")} value={fmt.currency(pl.netSales)} />
            <PeriodRow label={t("Expenses")} value={fmt.currency(pl.totalExpenses)} />
            <PeriodRow label={t("Payroll cost")} value={fmt.currency(pl.payrollCost)} />
            <PeriodRow strong label={t("Net profit")} value={fmt.currency(pl.netProfit)} />
            <PeriodRow
              label={t("Cash count differences ({days} days closed)", { days: preview.data.snapshot.cashClosings.days })}
              value={fmt.currency(preview.data.snapshot.cashClosings.totalVariance)}
            />
            {preview.data.pendingExpenses > 0 && (
              <p role="alert" className="mt-1 text-sm text-destructive">
                {t("{count} expenses still wait for approval. Decide them before closing.", { count: preview.data.pendingExpenses })}
              </p>
            )}
          </div>
        )}
        {canClose ? (
          <>
            <Input aria-label={t("Note (optional)")} placeholder={t("Note (optional)")} value={noteText} onChange={(e) => setNoteText(e.target.value)} />
            <div>
              <Button
                disabled={!preview.data || preview.data.pendingExpenses > 0 || alreadyClosed || close.isPending}
                onClick={() =>
                  close.mutate(
                    { kind, periodStart, note: noteText.trim() || undefined },
                    {
                      onSuccess: () => {
                        show("success", t("Period closed."));
                        setNoteText("");
                      },
                      onError: (e) => show("error", errMsg(e, t("Something went wrong"))),
                    },
                  )
                }
              >
                {alreadyClosed ? t("Already closed") : kind === "MONTH" ? t("Close this month") : t("Close this year")}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t("Ask an owner or administrator to close this period.")}</p>
        )}
        <StatusNote note={note} onClear={clear} />
      </Card>

      <ReasonDialog
        open={reopening !== null}
        onOpenChange={(o) => !o && setReopening(null)}
        title={t("Reopen this period?")}
        description={t("Changes dated inside it will be allowed again. Who reopened it and why is kept on record.")}
        reasons={["Missed an invoice", "Correcting an entry", "Auditor request"].map((r) => t(r))}
        confirmLabel={t("Reopen")}
        keepLabel={t("Keep it closed")}
        onSubmit={(reason) => reopen.mutateAsync({ id: reopening as string, reason }).then(() => setReopening(null))}
      />

      <Card className="flex flex-col divide-y divide-border p-2">
        {closings && closings.length > 0 ? (
          closings.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
              <div className="min-w-0">
                <span className="font-medium">{c.kind === "YEAR" ? t("Year") : t("Month")}</span>
                <span className="ml-2">{rangeText(c.periodStart, c.periodEnd)}</span>
                {c.reopenReason && c.status === "REOPENED" && (
                  <p className="text-xs text-muted-foreground">{t("Reopened: {reason}", { reason: c.reopenReason })}</p>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="tabular-nums text-muted-foreground">
                  {t("Net profit")} {fmt.currency(c.snapshot.profitAndLoss.netProfit)}
                </span>
                <Badge variant={c.status === "LOCKED" ? "default" : "outline"}>{c.status === "LOCKED" ? t("Closed") : t("Reopened")}</Badge>
                {canClose && c.status === "LOCKED" && (
                  <Button size="sm" variant="ghost" onClick={() => setReopening(c.id)}>
                    {t("Reopen")}
                  </Button>
                )}
              </div>
            </div>
          ))
        ) : (
          <p className="p-6 text-center text-sm text-muted-foreground">{t("No closed months or years yet.")}</p>
        )}
      </Card>
    </div>
  );
}

function PeriodRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between py-0.5", strong && "font-semibold")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
