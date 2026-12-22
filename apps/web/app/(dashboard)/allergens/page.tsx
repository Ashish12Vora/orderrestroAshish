"use client";

import { useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { useBranch } from "@/hooks/use-branch";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import { useAllergenWorkspace } from "@/hooks/use-allergens";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AllergenSettings } from "@/components/allergens/allergen-settings";
import { AllergenEvidence } from "@/components/allergens/allergen-evidence";

export default function AllergensPage() {
  const { branchId } = useBranch();
  return branchId ? <Workspace key={branchId} branchId={branchId} /> : null;
}
function Workspace({ branchId }: { branchId: string }) {
  const { t } = useI18n();
  const { data: me } = useCurrentUser();
  const canView = hasPermission(me?.user, "allergens.view");
  const canManage = hasPermission(me?.user, "allergens.manage");
  const canReview = hasPermission(me?.user, "allergens.review");
  const workspace = useAllergenWorkspace(branchId, canView);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("active");
  const data = workspace.data;
  const items = (data?.subjects ?? []).filter(s => (status === "all" || (status === "active" ? s.active : !s.active)) && (kind === "all" || s.key.startsWith(`${kind}:`)) && s.name.toLowerCase().includes(search.toLowerCase()));
  if (me && !canView) return <p>{t("You do not have permission to view allergen evidence.")}</p>;
  return <div className="flex flex-col gap-6">
    <div className="flex items-center justify-between gap-4"><div><h1 className="text-[32px] font-semibold tracking-tight">{t("Allergen information")}</h1><p className="text-sm text-muted-foreground">{t("Source declarations, recipe dependencies and review history")}</p></div><Button variant="outline" onClick={() => void workspace.refetch()} disabled={workspace.isFetching}><RefreshCw className="mr-2 h-4 w-4" />{t("Refresh")}</Button></div>
    <p className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">{t("This records declarations; it does not certify food safety. Review the workflow and local requirements with a qualified professional.")}</p>
    {workspace.isPending && <p role="status">{t("Loading…")}</p>}
    {workspace.isError && <p role="alert" className="text-destructive">{t("Could not load allergen information. Try again.")}</p>}
    {data && canManage && <AllergenSettings key={data.settings?.version ?? "new"} branchId={branchId} settings={data.settings} />}
    {data?.settings?.enabled && <div className="grid items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
      <section className="rounded-2xl border border-border bg-card p-4" aria-label={t("Products to review")}>
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" aria-label={t("Search products")} placeholder={t("Search products")} value={search} onChange={e => setSearch(e.target.value)} /></div>
        <label className="mt-3 flex flex-col gap-1 text-xs text-muted-foreground">{t("Product type")}<select className="rounded-lg border border-border bg-background p-2 text-sm text-foreground" value={kind} onChange={e => setKind(e.target.value)}>{[["all", "All"], ["menu", "Menu items"], ["ingredient", "Ingredients"], ["modifier", "Modifiers"]].map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
        <label className="mt-3 flex flex-col gap-1 text-xs text-muted-foreground">{t("Product status")}<select className="rounded-lg border border-border bg-background p-2 text-sm text-foreground" value={status} onChange={e => setStatus(e.target.value)}>{[["active", "Active"], ["retired", "Retired"], ["all", "All"]].map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
        <div className="mt-3 flex max-h-[650px] flex-col gap-1 overflow-y-auto">{items.map(item => <button key={item.key} className={`rounded-xl border p-3 text-left ${selected === item.key ? "border-primary bg-primary/5" : "border-transparent hover:bg-secondary"}`} aria-pressed={selected === item.key} onClick={() => setSelected(item.key)}><span className="block text-sm font-medium">{item.name}</span><span className={`mt-1 block text-xs ${item.summary.complete ? "text-muted-foreground" : "text-warning"}`}>{t(item.summary.complete ? "Declarations reviewed" : "Needs review")}</span></button>)}</div>
        {!items.length && <p className="py-5 text-sm text-muted-foreground">{t("No matching products")}</p>}
      </section>
      {selected ? <AllergenEvidence key={selected} branchId={branchId} subjectKey={selected} catalog={data.settings.catalog} suppliers={data.suppliers} canManage={canManage} canReview={canReview} onSelect={setSelected} /> : <div className="rounded-2xl border border-dashed border-border p-12 text-center text-muted-foreground">{t("Select a product to inspect its evidence and dependencies.")}</div>}
    </div>}
  </div>;
}
