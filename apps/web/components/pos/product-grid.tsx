"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import { useState, useEffect } from "react";
import { PauseBadge } from "@/components/menu/pause-badge";
import { Input } from "@/components/ui/input";
import { QueryError } from "@/components/ui/query-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMenuCosts, useMfgSettings } from "@/hooks/use-manufacturing";
import { useCategories, type useMenuItems, type MenuItem } from "@/hooks/use-menu";
import { toInclusivePrice } from "@/lib/pricing-preview";
import { findItemByCode, itemCodeMatches } from "@/lib/pos-scan";

export function ProductGrid({
  branchId,
  onSelect,
  menu,
  pauseLabels,
  taxMode = "INCLUSIVE",
}: {
  branchId: string | null;
  onSelect: (item: MenuItem) => void;
  menu: ReturnType<typeof useMenuItems>;
  pauseLabels: ReadonlyMap<string, string>;
  taxMode?: "INCLUSIVE" | "EXCLUSIVE";
}) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const { data: categories } = useCategories(branchId);
  const [activeCategoryId, setActiveCategoryId] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);
  const { data: items, isLoading, isError, error, refetch, isFetching } = menu;

  // Optional line under each price: the posted production cost (today's when there was a batch today). Off until someone
  // switches it on here, remembered on this device. Only shown to people allowed to see cost reports, and only when costing is on.
  const { data: mfg } = useMfgSettings(branchId);
  const canSeeCost = !!mfg?.enabled && mfg.canReport;
  const [showCost, setShowCost] = useState(() => {
    try { return typeof window !== "undefined" && localStorage.getItem("pos.showProductionCost") === "1"; } catch { return false; }
  });
  const toggleCost = () => {
    const next = !showCost;
    setShowCost(next);
    try { localStorage.setItem("pos.showProductionCost", next ? "1" : "0"); } catch { /* not remembered */ }
  };
  const { data: costs } = useMenuCosts(branchId, canSeeCost && showCost);
  const costOf = new Map((costs?.items ?? []).map((c) => [c.menuItemId, c]));

  // Archived items (deleted but kept for old orders) are not for sale. A typed/scanned barcode or SKU also finds its item.
  const sellable = items?.filter((i) => i.isActive && (!activeCategoryId || i.categoryId === activeCategoryId));
  const needle = debouncedSearch.toLowerCase();
  const filtered = sellable?.filter(
    (i) => i.name.toLowerCase().includes(needle) || (!!needle && itemCodeMatches(i, debouncedSearch)),
  );

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          placeholder={t("Search menu…")}
          aria-label={t("Search menu")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            // A scanner focused in this box ends with Enter: add the exact barcode/SKU match and clear the box.
            if (e.key !== "Enter") return;
            const hit = findItemByCode(items, search);
            if (!hit) return;
            e.preventDefault();
            onSelect(hit);
            setSearch("");
          }}
          className="h-11 sm:flex-1"
        />
        {categories && categories.length > 0 && (
          <Select
            value={activeCategoryId ?? "all"}
            onValueChange={(v) => setActiveCategoryId(!v || v === "all" ? undefined : v)}
          >
            <SelectTrigger aria-label={t("Category")} className="h-11 w-full sm:w-56">
              <SelectValue>
                {(value: string | null) => {
                  const c = categories.find((x) => x.id === value);
                  return c ? `${c.name} (${c._count.items})` : t("All categories");
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All categories")}</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} ({c._count.items})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {canSeeCost && (
          <button
            type="button"
            role="switch"
            aria-checked={showCost}
            onClick={toggleCost}
            className="flex h-11 shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span aria-hidden className={`relative inline-block h-5 w-9 rounded-full transition-colors ${showCost ? "bg-primary" : "bg-muted-foreground/40"}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${showCost ? "left-[1.125rem]" : "left-0.5"}`} />
            </span>
            {t("Show production cost")}
          </button>
        )}
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {isError && !items ? (
        <QueryError error={error} what={t("the menu")} onRetry={() => void refetch()} retrying={isFetching} />
      ) : (
      <div
        className="grid flex-1 content-start gap-3 overflow-y-auto pb-4 [grid-template-columns:repeat(auto-fill,minmax(9.5rem,1fr))]"
        style={{ gridAutoRows: showCost ? "9.75rem" : "7.5rem" }}
      >
        {isLoading &&
          Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-full rounded-2xl" />)}
        {filtered?.map((item) => {
          const c = showCost ? costOf.get(item.id) : undefined;
          const price = item.soldByWeight
            ? `${fmt.currency(toInclusivePrice(Number(item.weightPricePerKg ?? 0), Number(item.taxRatePercent ?? 0), taxMode))}/kg`
            : fmt.currency(toInclusivePrice(Number(item.price), Number(item.taxRatePercent ?? 0), taxMode));
          return (
            <button
              key={item.id}
              type="button"
              title={item.name}
              aria-label={`${item.name}, ${price}`}
              disabled={pauseLabels.has(item.id)}
              onClick={() => onSelect(item)}
              className="flex h-full min-w-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-border bg-card p-3 text-left shadow-sm transition-all enabled:hover:-translate-y-0.5 enabled:hover:border-primary/50 enabled:hover:shadow-md enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-muted/30"
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.isVeg ? "bg-success" : "bg-destructive"}`} />
                <PauseBadge label={pauseLabels.get(item.id)} />
              </span>
              <span className="line-clamp-2 w-full min-w-0 text-sm font-medium leading-snug text-foreground [overflow-wrap:break-word] [hyphens:auto]">
                {item.name}
              </span>
              <span className="mt-auto flex w-full items-baseline justify-between gap-2">
                <span className="text-base font-semibold tabular-nums text-foreground">{price}</span>
                {item.halfPrice != null && (
                  <span className="truncate text-[11px] tabular-nums text-muted-foreground">
                    {t("Half {formatCurrency}", { formatCurrency: fmt.currency(toInclusivePrice(Number(item.halfPrice), Number(item.taxRatePercent ?? 0), taxMode)) })}
                  </span>
                )}
              </span>
              {showCost && (
                <span
                  className="block h-8 w-full overflow-hidden border-t border-border/70 pt-1 text-[11px] leading-snug text-muted-foreground"
                  data-testid={c ? "pos-production-cost" : undefined}
                  title={c ? t("Difference {formatCurrency} before expenses, discounts and tax", { formatCurrency: fmt.currency(c.indicativeDifference) }) : undefined}
                >
                  {c && (
                    <>
                      <span className="block truncate">
                        {c.isToday ? t("Today’s production cost") : t("Production cost ({toLocaleDateString}, not today)", { toLocaleDateString: new Date(`${c.costDate}T12:00:00`).toLocaleDateString(fmt.localeTag, { day: "numeric", month: "short" }) })}
                      </span>
                      <b className="tabular-nums text-foreground">{fmt.currency(c.costPerPortion)}</b>
                    </>
                  )}
                </span>
              )}
            </button>
          );
        })}
        {filtered?.length === 0 && !isLoading && (
          <p className="col-span-full py-10 text-center text-sm text-muted-foreground">
            {search ? <>{t("No items match \"{search}\"", { search })}</> : t("No items in this category yet")}
          </p>
        )}
      </div>
      )}
      </div>
    </div>
  );
}
