"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { useStaffFormat } from "@/hooks/use-staff-format";
import { InventoryTabs } from "@/components/inventory/inventory-tabs";
import { StockJournalVoucher } from "@/components/inventory/stock-journal-voucher";
import { ManufacturingBatchDialog } from "@/components/inventory/manufacturing-batch-dialog";
import { useMfgSettings, useSetMfgEnabled } from "@/hooks/use-manufacturing";
import { ProductionEntryDialog } from "@/components/inventory/production-entry-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import { useBranch } from "@/hooks/use-branch";
import {
  csvUrl,
  type ProductionEntry,
  useProductionAction,
  useProductionEntries,
  useProductionReport,
  useStockItems,
} from "@/hooks/use-stock-journal";
import { ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { SearchSelect } from "@/components/ui/search-select";

const today = () => new Date().toISOString().slice(0, 10);
const startOf = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const endOf = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

const STATUS_LABEL = { DRAFT: "Draft", POSTED: "Posted", VOIDED: "Reversed" } as const;

export function ProductionView({ embedded = false }: { embedded?: boolean }) {
  const { t } = useI18n();
  const fmt = useStaffFormat();
  const { branchId } = useBranch();
  const { data: me } = useCurrentUser();
  const canReverse = hasPermission(me?.user, "production.void");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [productId, setProductId] = useState("");
  const [shift, setShift] = useState("");
  const [location, setLocation] = useState("");
  const filters = { from: startOf(from), to: endOf(to), productId, shift, location };
  const { data: items } = useStockItems(branchId);
  const { data: entries, isLoading, isError } = useProductionEntries(branchId, filters);
  const { data: report } = useProductionReport(branchId, filters);
  const act = useProductionAction(branchId);
  const [creating, setCreating] = useState(false);
  const [costed, setCosted] = useState(false);
  const [voucher, setVoucher] = useState(false);
  const { data: mfg } = useMfgSettings(branchId);
  const setMfg = useSetMfgEnabled(branchId);
  const canAdmin = hasPermission(me?.user, "settings.manage");
  const [correcting, setCorrecting] = useState<ProductionEntry | null>(null);
  const [voiding, setVoiding] = useState<ProductionEntry | null>(null);
  const [reason, setReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);

  const doVoid = () => {
    if (!voiding) return;
    setVoidError(null);
    act.mutate(
      { id: voiding.id, action: "void", body: { reason } },
      {
        onSuccess: () => { toast.success(t("Entry reversed. Stock was put back.")); setVoiding(null); setReason(""); },
        onError: (e) => setVoidError(e instanceof ApiError ? e.message : t("Could not reverse")),
      },
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {embedded ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {mfg?.enabled && <Button variant="outline" onClick={() => setCosted(true)}>{t("Guided costed batch")}</Button>}
        <Button variant="outline" onClick={() => setCreating(true)}>{t(mfg?.enabled ? "Quantity-only entry" : "New production entry")}</Button>
      </div>
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-semibold tracking-tight text-foreground">{t("Inventory")}</h1>
          <p className="text-sm text-muted-foreground">{t("Stock, daily production, purchasing, and food waste")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setVoucher(true)}>{t("Stock journal voucher")}</Button>
          {mfg?.enabled && <Button variant="outline" onClick={() => setCosted(true)}>{t("Guided costed batch")}</Button>}
          <Button variant={mfg?.enabled ? "outline" : "default"} onClick={() => setCreating(true)}>{t(mfg?.enabled ? "Quantity-only entry" : "New production entry")}</Button>
        </div>
      </div>

      <InventoryTabs />
        </>
      )}

      {canAdmin && mfg && (
        <Card className="flex flex-col gap-2 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p><b>{t(mfg.enabled ? "Manufacturing costing is on." : "Manufacturing costing is off.")}</b> {t(mfg.enabled ? "Batches can record costs, cost per unit and a menu price change; the POS shows the Food Manufacturing Costs card." : "Turn it on to cost batches, see cost per unit and use the POS card. Turning it off later keeps every past batch and report.")}</p>
          <Button variant="outline" disabled={setMfg.isPending} onClick={() => { if (!mfg.enabled || window.confirm(t("Turn off manufacturing costing? Past batches and reports are kept; new costed batches and the POS card are hidden."))) setMfg.mutate(!mfg.enabled, { onError: (e) => toast.error(e instanceof ApiError ? e.message : t("Could not change that")) }); }}>{t(mfg.enabled ? "Turn off" : "Turn on")}</Button>
        </Card>
      )}

      <Card className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
        <div className="flex flex-col gap-1.5"><Label htmlFor="f-from">{t("From")}</Label><Input id="f-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="f-to">{t("To")}</Label><Input id="f-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-prod">{t("Product")}</Label>
          <SearchSelect id="f-prod" value={productId} onChange={setProductId} placeholder={t("All")}
            options={[{ value: "", label: t("All") }, ...(items ?? []).filter((i) => i.kind === "PREPARED").map((i) => ({ value: i.id, label: i.name, hint: i.category ?? undefined }))]} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-shift">{t("Shift")}</Label>
          <SearchSelect id="f-shift" value={shift} onChange={setShift} placeholder={t("All")}
            options={[{ value: "", label: t("All") }, ...["Morning", "Afternoon", "Evening", "Night"].map((s) => ({ value: s, label: t(s) }))]} />
        </div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="f-loc">{t("Location")}</Label><Input id="f-loc" value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t("Any")} /></div>
        <div className="flex items-end"><a className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-sm hover:bg-muted" href={csvUrl("production/export.csv", branchId, filters)}>{t("Export CSV")}</a></div>
      </Card>

      {report && report.entryCount > 0 && (
        <section aria-label={t("Daily summary")} className="grid gap-4 md:grid-cols-2">
          <Card className="p-4">
            <h2 className="mb-2 text-sm font-semibold">{t("Produced")}</h2>
            <ul className="flex flex-col gap-1 text-sm">
              {report.produced.map((p) => (<li key={p.ingredientId} className="flex justify-between"><span>{p.name}</span><span className="tabular-nums">{p.quantity} {p.unit}</span></li>))}
            </ul>
          </Card>
          <Card className="p-4">
            <h2 className="mb-2 text-sm font-semibold">{t("Ingredients used")}</h2>
            <ul className="flex flex-col gap-1 text-sm">
              {report.consumed.map((p) => (<li key={p.ingredientId} className="flex justify-between"><span>{p.name}</span><span className="tabular-nums">{p.quantity} {p.unit}</span></li>))}
            </ul>
          </Card>
          <p className="text-xs text-muted-foreground md:col-span-2">{t("Posted entries in this period only. Quantities, no costs.")}</p>
        </section>
      )}

      <section aria-label={t("Entries")} className="flex flex-col gap-3">
        {isLoading ? (
          Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)
        ) : isError ? (
          <Card className="p-6 text-sm text-destructive">{t("Could not load production entries. Check the connection and try again.")}</Card>
        ) : entries && entries.length > 0 ? (
          entries.map((e) => (
            <Card key={e.id} className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{e.entryNo}</span>
                <Badge variant={e.status === "POSTED" ? "default" : "outline"}>{t(STATUS_LABEL[e.status])}</Badge>
                <span className="text-sm text-muted-foreground">{new Date(e.producedAt).toLocaleString(fmt.localeTag)}</span>
                {e.shift && <span className="text-sm text-muted-foreground">· {e.shift}</span>}
                {e.location && <span className="text-sm text-muted-foreground">· {e.location}</span>}
                {e.responsibleName && <span className="text-sm text-muted-foreground">· {e.responsibleName}</span>}
              </div>
              <div className="grid gap-3 text-sm md:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">{t("Made")}</p>
                  {e.lines.filter((l) => l.role === "OUTPUT").map((l) => (<p key={l.id} className="tabular-nums">{l.enteredQuantity} {l.enteredUnit} {l.ingredient.name}</p>))}
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">{t("Used")}</p>
                  {e.lines.filter((l) => l.role === "INPUT").map((l) => (<p key={l.id} className="tabular-nums">{l.enteredQuantity} {l.enteredUnit} {l.ingredient.name}</p>))}
                </div>
              </div>
              {e.voidReason && <p className="text-sm text-muted-foreground">{t("Reversed: {reason}", { reason: e.voidReason })}</p>}
              {e.correctsEntry && <p className="text-sm text-muted-foreground">{t("Corrects {entryNo}", { entryNo: e.correctsEntry.entryNo })}</p>}
              {e.correctedBy.length > 0 && <p className="text-sm text-muted-foreground">{t("Replaced by {entryNos}", { entryNos: e.correctedBy.map((c) => c.entryNo).join(", ") })}</p>}
              <div className="flex flex-wrap gap-2">
                {e.status === "DRAFT" && (<Button size="sm" onClick={() => act.mutate({ id: e.id, action: "post" }, { onSuccess: () => toast.success(t("Posted")), onError: (er) => toast.error(er instanceof ApiError ? er.message : t("Could not post")) })}>{t("Post")}</Button>)}
                {e.status === "POSTED" && canReverse && (<>
                  <Button size="sm" variant="outline" onClick={() => setCorrecting(e)}>{t("Correct")}</Button>
                  <Button size="sm" variant="destructive" onClick={() => { setVoiding(e); setVoidError(null); }}>{t("Reverse")}</Button>
                </>)}
              </div>
            </Card>
          ))
        ) : (
          <Card className="flex flex-col items-center gap-2 py-14 text-center">
            <p className="text-sm font-medium">{t("No production recorded for this period")}</p>
            <p className="text-sm text-muted-foreground">{t("Record a batch to see what was made and what it used.")}</p>
            <Button size="sm" onClick={() => setCreating(true)}>{t("New production entry")}</Button>
          </Card>
        )}
      </section>

      {voucher && <StockJournalVoucher branchId={branchId} open onOpenChange={setVoucher} />}
      {costed && <ManufacturingBatchDialog branchId={branchId} open onOpenChange={setCosted} />}
      {creating && <ProductionEntryDialog key="new" branchId={branchId} open onOpenChange={setCreating} />}
      {correcting && <ProductionEntryDialog key={correcting.id} branchId={branchId} open correcting={correcting} onOpenChange={(o) => !o && setCorrecting(null)} />}

      <Dialog open={!!voiding} onOpenChange={(o) => !o && setVoiding(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Reverse {entryNo}?", { entryNo: voiding?.entryNo ?? "" })}</DialogTitle>
            <DialogDescription>{t("The ingredients go back into stock and the finished quantity comes out. The original entry stays on record as reversed.")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="v-reason">{t("Reason")}</Label>
            <Input id="v-reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </div>
          {voidError && <p role="alert" className="text-sm text-destructive">{voidError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoiding(null)}>{t("Keep it")}</Button>
            <Button variant="destructive" disabled={reason.trim().length < 3 || act.isPending} onClick={doVoid}>{t("Reverse entry")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
