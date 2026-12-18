"use client";

import { useI18n } from "@/lib/i18n/context";
import { toast } from "@/lib/toast";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useUpdateBranchSettings, type BranchSettings } from "@/hooks/use-settings";

export function KitchenTicketsCard({
  branchId,
  branch,
}: {
  branchId: string | null;
  branch: BranchSettings;
}) {
  const { t } = useI18n();
  const update = useUpdateBranchSettings(branchId);
  const save = (dto: {
    ticketMode?: "KDS" | "BILL_ONLY";
    kdsFastFlow?: boolean;
    customerOrderingPaused?: boolean;
  }) =>
    update.mutate(dto, {
      onSuccess: () => toast.success(t("Saved")),
      onError: (err) => toast.error(err instanceof Error ? err.message : t("Could not save")),
    });

  const counterOnly = branch.ticketMode === "BILL_ONLY";

  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="text-[18px] font-medium text-foreground">{t("Kitchen tickets")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Counter-service branches can turn kitchen tickets off completely: orders from every channel (POS, table QR, kiosk, online) become bills only — no KOT is created and nothing is sent to the Kitchen Display. That is the simple mode for takeaway counters: order, print the bill, take payment.")}
        </p>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-4">
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="ticket-mode">{t("Generate kitchen tickets")}</Label>
          <p className="text-xs text-muted-foreground">
            {t("On = every order creates a kitchen ticket (default). Off = counter-only simple mode: orders are bills only on every channel, nothing goes to the Kitchen Display.")}
          </p>
        </div>
        <Switch
          id="ticket-mode"
          checked={!counterOnly}
          disabled={update.isPending}
          onCheckedChange={(v) => save({ ticketMode: v ? "KDS" : "BILL_ONLY" })}
        />
      </div>
      {!counterOnly && (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-4">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor="kds-fast-flow">{t("Fast kitchen flow")}</Label>
            <p className="text-xs text-muted-foreground">
              {t("On = a new ticket's main button is “Start cooking”, skipping the accept step (still recorded). Fewer taps per ticket. Off = the full New → Accepted → Preparing → Ready → Served steps.")}
            </p>
          </div>
          <Switch
            id="kds-fast-flow"
            checked={branch.kdsFastFlow}
            disabled={update.isPending}
            onCheckedChange={(v) => save({ kdsFastFlow: v })}
          />
        </div>
      )}
      <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-4">
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="customer-ordering-paused">{t("Pause customer ordering")}</Label>
          <p className="text-xs text-muted-foreground">
            {t("On = guests cannot place new orders from the kiosk or table QR (they are asked to order at the counter). Staff POS keeps working. Switch this on if fake orders appear, then check the Incoming orders.")}
          </p>
        </div>
        <Switch
          id="customer-ordering-paused"
          checked={branch.customerOrderingPaused}
          disabled={update.isPending}
          onCheckedChange={(v) => save({ customerOrderingPaused: v })}
        />
      </div>
    </Card>
  );
}
