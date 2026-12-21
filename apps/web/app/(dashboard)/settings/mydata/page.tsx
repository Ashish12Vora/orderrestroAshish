"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { useStaffFormat } from "@/hooks/use-staff-format";
import { toast } from "@/lib/toast";
import { SettingsTabs } from "@/components/settings/settings-tabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useBranch } from "@/hooks/use-branch";
import { useSettings } from "@/hooks/use-settings";
import {
  useMydataActions,
  useMydataRecords,
  useMydataSettings,
  type MydataEnvironment,
  type MydataRecordRow,
  type MydataSettings,
} from "@/hooks/use-mydata";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

const STATUS_LABEL: Record<MydataRecordRow["status"], string> = {
  PENDING: "Waiting to send",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  ERROR: "Will retry",
  CANCELLED: "Cancelled",
};

interface Row {
  rate: string;
  category: string;
}

function SettingsForm({ branchId, s }: { branchId: string; s: MydataSettings }) {
  const { t } = useI18n();
  const { save } = useMydataActions(branchId);
  const [enabled, setEnabled] = useState(s.enabled);
  const [environment, setEnvironment] = useState<MydataEnvironment>(s.environment);
  const [userId, setUserId] = useState(s.aadeUserId);
  const [key, setKey] = useState("");
  const [series, setSeries] = useState(s.seriesPrefix);
  const [establishment, setEstablishment] = useState(String(s.establishment));
  const [rows, setRows] = useState<Row[]>(
    Object.entries(s.vatCategories).map(([rate, category]) => ({ rate, category: String(category) })),
  );
  const hasRecords = Object.values(s.counts).some((n) => n > 0);

  const submit = () => {
    const vatCategories: Record<string, number> = {};
    for (const r of rows) {
      if (!r.rate.trim()) continue;
      vatCategories[String(Number(r.rate))] = Number(r.category);
    }
    save.mutate(
      {
        enabled,
        environment,
        aadeUserId: userId,
        subscriptionKey: key || undefined,
        seriesPrefix: series,
        establishment: Number(establishment) || 0,
        vatCategories,
      },
      {
        onSuccess: () => {
          setKey("");
          toast.success(t("Saved"));
        },
        onError: (e) => toast.error(errMsg(e, t("Something went wrong"))),
      },
    );
  };

  return (
    <Card className="flex max-w-3xl flex-col gap-5 p-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t("Greece myDATA")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Every paid sale becomes a retail receipt and every refund a credit note, reported to the Greek tax authority (AADE) through myDATA.")}
        </p>
      </div>

      <div role="note" className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
        <strong>{t("Implemented, not certified.")}</strong>{" "}
        {t("This has not been run against AADE’s test or live service. It reports to myDATA only: it does not replace a certified fiscal device or provider where Greek law requires one. Test with the myDATA test environment and ask your accountant before relying on it.")}
      </div>

      {s.problems.length > 0 && (
        <ul className="list-disc rounded-xl border border-destructive/30 bg-destructive/5 p-4 pl-8 text-sm text-destructive">
          {s.problems.map((p) => (
            <li key={p}>{t(p)}</li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between gap-4">
        <div>
          <Label htmlFor="md-enabled">{t("Report sales to myDATA at this branch")}</Label>
          <p className="text-xs text-muted-foreground">{t("A sale is never blocked by myDATA. A document that cannot be built shows as Rejected below.")}</p>
        </div>
        <Switch id="md-enabled" checked={enabled} onCheckedChange={setEnabled} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="md-env">{t("Environment")}</Label>
          <select
            id="md-env"
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            value={environment}
            onChange={(e) => setEnvironment(e.target.value as MydataEnvironment)}
          >
            <option value="TEST">{t("Test (myDATA development)")}</option>
            <option value="PRODUCTION">{t("Production")}</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="md-est">{t("Establishment number")}</Label>
          <Input id="md-est" inputMode="numeric" value={establishment} onChange={(e) => setEstablishment(e.target.value)} />
          <p className="text-xs text-muted-foreground">{t("0 for the head office, as registered with AADE.")}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="md-user">{t("myDATA user id")}</Label>
          <Input id="md-user" autoComplete="off" value={userId} onChange={(e) => setUserId(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="md-key">{t("myDATA subscription key")}</Label>
          <Input
            id="md-key"
            type="password"
            autoComplete="off"
            value={key}
            placeholder={s.hasSubscriptionKey ? t("Saved. Type to replace it.") : ""}
            onChange={(e) => setKey(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t("Stored encrypted and never shown again.")}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="md-series">{t("Receipt series")}</Label>
          <Input id="md-series" value={series} maxLength={12} disabled={hasRecords} onChange={(e) => setSeries(e.target.value)} />
          <p className="text-xs text-muted-foreground">{t("Next number: {seriesPrefix}-{next}", { seriesPrefix: s.seriesPrefix, next: s.nextNumber })}</p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div>
          <h3 className="font-medium text-foreground">{t("VAT categories")}</h3>
          <p className="text-sm text-muted-foreground">
            {t("Which myDATA VAT category each tax rate on your menu is reported as. A sale with a rate that is not listed here is rejected, never guessed.")}
          </p>
        </div>
        {rows.map((r, i) => (
          <div key={i} className="flex items-end gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`md-rate-${i}`} className="text-xs">{t("VAT rate %")}</Label>
              <Input id={`md-rate-${i}`} inputMode="decimal" className="w-28" value={r.rate} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`md-cat-${i}`} className="text-xs">{t("myDATA category")}</Label>
              <Input id={`md-cat-${i}`} inputMode="numeric" className="w-28" value={r.category} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))} />
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              {t("Remove")}
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, { rate: "", category: "" }])}>
            {t("Add a rate")}
          </Button>
        </div>
      </div>

      <div className="flex justify-end">
        <Button disabled={save.isPending} onClick={submit}>
          {t("Save")}
        </Button>
      </div>
    </Card>
  );
}

function Records({ branchId, s }: { branchId: string; s: MydataSettings }) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const { data, isLoading } = useMydataRecords(branchId);
  const { send } = useMydataActions(branchId);

  return (
    <Card className="flex flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">{t("Documents")}</h2>
          <p className="text-sm text-muted-foreground">
            {Object.entries(s.counts)
              .map(([k, n]) => `${n} ${fmt.label(STATUS_LABEL[k as MydataRecordRow["status"]] ?? k)}`)
              .join(" · ") || t("No documents yet.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={send.isPending}
            onClick={() =>
              send.mutate(undefined, {
                onSuccess: (r) => toast.success(r.sent ? (r.sent === 1 ? t("Sent {sent} document", { sent: r.sent }) : t("Sent {sent} documents", { sent: r.sent })) : t("Nothing to send right now")),
                onError: (e) => toast.error(errMsg(e, t("Something went wrong"))),
              })
            }
          >
            {t("Send now")}
          </Button>
          <Button variant="outline" size="sm" nativeButton={false} render={<a href={`/api/v1/mydata/export.xml?branchId=${encodeURIComponent(branchId)}`} />}>
            {t("Export XML")}
          </Button>
        </div>
      </div>
      {isLoading ? (
        <Skeleton className="h-24" />
      ) : !data || data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Documents appear here as sales are paid.")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">{t("Document")}</th>
                <th className="py-2 pr-4">{t("Date")}</th>
                <th className="py-2 pr-4 text-right">{t("Total")}</th>
                <th className="py-2 pr-4">{t("Status")}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="py-2 pr-4 font-mono text-xs">
                    {r.series}-{r.number} <span className="text-muted-foreground">{r.invoiceType}</span>
                    {r.mark && <span className="block text-muted-foreground">{t("AADE mark: {mark}", { mark: r.mark })}</span>}
                  </td>
                  <td className="py-2 pr-4">{r.issueDate}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{fmt.currency(r.totalCents / 100, r.currency)}</td>
                  <td className={cn("py-2 pr-4", r.status === "REJECTED" && "text-destructive")}>
                    {fmt.label(STATUS_LABEL[r.status])}
                    {r.errorText && <span className="block text-xs text-muted-foreground">{r.errorCode ? `${r.errorCode}: ` : ""}{r.errorText}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function MydataPage() {
  const { t } = useI18n();
  const { branchId } = useBranch();
  const { data, isLoading } = useMydataSettings(branchId);
  const country = useSettings(branchId).data?.branch.country;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[32px] font-semibold tracking-tight text-foreground">{t("Settings")}</h1>
        <p className="text-sm text-muted-foreground">{t("Restaurant, branch, and staff configuration")}</p>
      </div>
      <SettingsTabs />
      {country && country !== "GR" ? (
        <Card className="max-w-3xl p-6 text-sm">
          {t("myDATA applies only to branches in Greece. Set this branch’s country to Greece under General to use it.")}
        </Card>
      ) : isLoading || !data || !branchId ? (
        <Skeleton className="h-72 max-w-3xl rounded-xl" />
      ) : (
        <>
          <SettingsForm
            key={`${branchId}|${data.enabled}|${data.environment}|${data.seriesPrefix}|${data.aadeUserId}|${data.hasSubscriptionKey}|${JSON.stringify(data.vatCategories)}`}
            branchId={branchId}
            s={data}
          />
          <Records branchId={branchId} s={data} />
        </>
      )}
    </div>
  );
}
