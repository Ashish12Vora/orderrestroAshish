"use client";

import { combineAllergenSummaries, type AllergenSummary as AllergenInfo } from "@nodedr-restaurant/types";
import { AllergenSummary } from "@/components/allergens/allergen-summary";
import { useStaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { PauseBadge } from "@/components/menu/pause-badge";
import { Minus, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { DinerAssignment, Portion, PortionKind, Weighing } from "@/components/pos/cart-line";

// Structural subset of an item, so both the staff POS menu and the public
// QR menu can use this picker.
export interface PickerItem {
  allergenInformation?: AllergenInfo;
  id: string;
  name: string;
  // Items with a halfPrice get a Half / Full (/ Custom) section; price is the full portion.
  price?: string;
  halfPrice?: string | null;
  // Weighed items get a grams input instead of portions; the charge is
  // computed from weightPricePerKg here for display and authoritatively
  // on the server at order creation.
  soldByWeight?: boolean;
  weightPricePerKg?: string | null;
  isCombo?: boolean;
  comboMinSelect?: number;
  comboMaxSelect?: number;
  comboComponents?: {
    componentItemId: string;
    name: string;
    unavailable?: boolean;
  }[];
  modifierGroups: {
    modifierGroup: {
      id: string;
      name: string;
      minSelect: number;
      maxSelect: number;
      isRequired?: boolean;
      modifiers: { allergenInformation?: AllergenInfo; id: string; name: string; priceAdjustment: string; isDefault: boolean }[];
    };
  }[];
}

function defaultSelection(item: PickerItem): Record<string, Set<string>> {
  const defaults: Record<string, Set<string>> = {};
  for (const { modifierGroup } of item.modifierGroups) {
    const defaultIds = modifierGroup.modifiers.filter((m) => m.isDefault).map((m) => m.id);
    if (defaultIds.length > 0) defaults[modifierGroup.id] = new Set(defaultIds);
  }
  return defaults;
}

// Keyed by item.id from the parent so switching items mounts a fresh
// instance — that lets `selected`'s initial state be derived straight from
// `item` via useState's lazy initializer (a pure, one-time computation from
// props) instead of a useEffect + setState, which React's compiler-era
// lint rules flag as an avoidable derived-state effect.
function ModifierPickerBody({
  item,
  pauseLabel,
  formatPrice,
  allowCustom,
  onConfirm,
}: {
  item: PickerItem;
  pauseLabel?: string;
  formatPrice: (amount: number | string) => string;
  allowCustom: boolean;
  onConfirm: (modifierIds: string[], modifierLabel: string, portion?: Portion, weightGrams?: number, diner?: DinerAssignment, weighing?: Weighing, comboSelections?: { componentItemId: string; quantity: number }[]) => void;
}) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const hasPortions = item.halfPrice != null && !item.soldByWeight;
  const [weightInput, setWeightInput] = useState("");
  const [grossInput, setGrossInput] = useState("");
  const [tareInput, setTareInput] = useState("");
  const [portionKind, setPortionKind] = useState<PortionKind>("FULL");
  const [customLabel, setCustomLabel] = useState("");
  // Editable price per portion, pre-filled from the menu; staff can overwrite any of them.
  const [prices, setPrices] = useState<Record<PortionKind, string>>({
    HALF: item.halfPrice ?? "",
    FULL: item.price ?? "",
    CUSTOM: "",
  });
  const customPrice = prices[portionKind];
  const [selected, setSelected] = useState<Record<string, Set<string>>>(() => defaultSelection(item));
  const [seatInput, setSeatInput] = useState("");
  const [allergyInput, setAllergyInput] = useState("");
  // Choice-combo picks: componentItemId -> quantity (same component can
  // be picked repeatedly until the combo's max total is reached).
  const [comboQty, setComboQty] = useState<Record<string, number>>({});
  const comboTotal = Object.values(comboQty).reduce((n, q) => n + q, 0);
  const comboSelections = Object.entries(comboQty)
    .filter(([, q]) => q > 0)
    .map(([componentItemId, quantity]) => ({ componentItemId, quantity }));

  const groups = item.modifierGroups.map((g) => g.modifierGroup);

  const toggle = (groupId: string, modifierId: string, maxSelect: number) => {
    setSelected((prev) => {
      const current = new Set(prev[groupId] ?? []);
      if (current.has(modifierId)) {
        current.delete(modifierId);
      } else {
        if (maxSelect === 1) current.clear();
        else if (current.size >= maxSelect) return prev;
        current.add(modifierId);
      }
      return { ...prev, [groupId]: current };
    });
  };

  const handleConfirm = () => {
    // Choice-combo bounds (server re-validates): total picks must sit
    // between the combo's min and max.
    if ((item.comboMaxSelect ?? 0) > 0 && comboTotal < (item.comboMinSelect ?? 0)) {
      toast.error(
        t("Choose at least {min} option(s) for {name}", {
          min: item.comboMinSelect ?? 0,
          name: item.name,
        }),
      );
      return;
    }
    let weightGrams: number | undefined;
    let weighing: Weighing | undefined;
    if (item.soldByWeight) {
      if (grossInput.trim() !== "") {
        const gross = Number(grossInput);
        const tare = tareInput.trim() === "" ? 0 : Number(tareInput);
        if (
          !Number.isFinite(gross) || gross <= 0 || !Number.isInteger(gross) ||
          !Number.isFinite(tare) || tare < 0 || tare >= gross || !Number.isInteger(tare)
        ) {
          toast.error(t("Enter a weight in grams"));
          return;
        }
        weightGrams = gross - tare;
        weighing = { grossWeightGrams: gross, tareWeightGrams: tare };
      } else {
        const grams = Number(weightInput);
        if (!Number.isFinite(grams) || grams <= 0 || !Number.isInteger(grams)) {
          toast.error(t("Enter a weight in grams"));
          return;
        }
        weightGrams = grams;
      }
    }
    let diner: DinerAssignment | undefined;
    {
      const seat = seatInput.trim() === "" ? undefined : Number(seatInput);
      if (seat !== undefined && (!Number.isFinite(seat) || !Number.isInteger(seat) || seat <= 0)) {
        toast.error(t("Enter a seat number"));
        return;
      }
      const allergyNote = allergyInput.trim() || undefined;
      if (seat !== undefined || allergyNote) {
        diner = { seatNumber: seat, allergyNote };
      }
    }
    let portion: Portion | undefined;
    if (hasPortions) {
      const price = Number(customPrice);
      if (customPrice.trim() === "" || !Number.isFinite(price) || price < 0) {
        toast.error(t("Enter a price for the {value} portion", { value: fmt.code(portionKind) }));
        return;
      }
      portion =
        portionKind === "CUSTOM"
          ? { kind: "CUSTOM", customLabel: customLabel.trim() || undefined, customPrice: price }
          : { kind: portionKind, customPrice: price };
    }
    for (const group of groups) {
      const count = selected[group.id]?.size ?? 0;
      const min = Math.max(group.minSelect, group.isRequired ? 1 : 0);
      if (count < min) {
        toast.error(t("Choose at least {min} option(s) for {name}", { min, name: group.name }));
        return;
      }
    }
    const allSelected = groups.flatMap((g) => [...(selected[g.id] ?? [])]);
    const modifierLabel = groups
      .flatMap((g) => [...(selected[g.id] ?? [])].map((id) => g.modifiers.find((m) => m.id === id)?.name))
      .filter(Boolean)
      .join(", ");
    const picksLabel = comboSelections
      .map((s) => `${s.quantity}× ${item.comboComponents?.find((c) => c.componentItemId === s.componentItemId)?.name ?? s.componentItemId}`)
      .join(", ");
    const label = [modifierLabel, picksLabel].filter(Boolean).join(", ");
    onConfirm(
      allSelected,
      label,
      portion,
      weightGrams,
      diner,
      weighing,
      comboSelections.length > 0 ? comboSelections : undefined,
    );
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{item.name}</DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-5 py-2">
        <AllergenSummary information={combineAllergenSummaries([item.allergenInformation, ...Object.values(selected).flatMap(ids => [...ids]).map(id => groups.flatMap(g => g.modifiers).find(m => m.id === id)?.allergenInformation)])} />
        {hasPortions && (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">{t("Portion")}</h3>
            <div className={cn("grid gap-2", allowCustom ? "grid-cols-3" : "grid-cols-2")}>
              {(
                [
                  { kind: "HALF", label: t("Half"), price: item.halfPrice },
                  { kind: "FULL", label: t("Full"), price: item.price },
                  ...(allowCustom ? [{ kind: "CUSTOM", label: t("Custom"), price: null }] : []),
                ] as { kind: PortionKind; label: string; price?: string | null }[]
              ).map((opt) => (
                <button
                  key={opt.kind}
                  type="button"
                  aria-pressed={portionKind === opt.kind}
                  onClick={() => setPortionKind(opt.kind)}
                  className={cn(
                    "flex flex-col items-center gap-0.5 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors",
                    portionKind === opt.kind
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-border hover:bg-secondary",
                  )}
                >
                  <span>{opt.label}</span>
                  {opt.kind !== "CUSTOM" && prices[opt.kind] !== "" && (
                    <span className="text-xs font-normal tabular-nums text-muted-foreground">
                      {formatPrice(prices[opt.kind])}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className={cn("grid gap-2", portionKind === "CUSTOM" ? "grid-cols-[1fr_7rem]" : "grid-cols-1")}>
              {portionKind === "CUSTOM" && (
                <Input
                  placeholder={t("Label, e.g. Quarter")}
                  maxLength={40}
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  aria-label={t("Custom portion label")}
                />
              )}
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder={t("Price")}
                value={customPrice}
                onChange={(e) => setPrices((p) => ({ ...p, [portionKind]: e.target.value }))}
                aria-label={t("{value} portion price", { value: fmt.code(portionKind) })}
              />
            </div>
          </div>
        )}
        {item.soldByWeight && (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">{t("Weight (grams)")}</h3>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                inputMode="numeric"
                min="1"
                step="10"
                placeholder={t("Gross (grams)")}
                value={grossInput}
                onChange={(e) => setGrossInput(e.target.value)}
                aria-label={t("Gross (grams)")}
              />
              <Input
                type="number"
                inputMode="numeric"
                min="0"
                step="10"
                placeholder={t("Tare (grams)")}
                value={tareInput}
                onChange={(e) => setTareInput(e.target.value)}
                aria-label={t("Tare (grams)")}
              />
            </div>
            <Input
              type="number"
              inputMode="numeric"
              min="1"
              step="10"
              placeholder="250"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              aria-label={t("Weight (grams)")}
            />
            {(() => {
              const previewGrams =
                grossInput.trim() !== ""
                  ? Number(grossInput) - (tareInput.trim() === "" ? 0 : Number(tareInput))
                  : Number(weightInput);
              return previewGrams > 0 && item.weightPricePerKg != null ? (
                <p className="text-xs tabular-nums text-muted-foreground">
                  {previewGrams} g · {formatPrice((Number(item.weightPricePerKg) * previewGrams) / 1000)}
                </p>
              ) : null;
            })()}
          </div>
        )}
        {(item.comboMaxSelect ?? 0) > 0 && (item.comboComponents?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-2" role="group" aria-label={item.name}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-foreground">{item.name}</h3>
              <span className="text-xs text-muted-foreground" aria-live="polite">
                {t("{count} of {max} selected", { count: comboTotal, max: item.comboMaxSelect ?? 0 })}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {item.comboComponents!.map((c) => {
                const qty = comboQty[c.componentItemId] ?? 0;
                return (
                  <div
                    key={c.componentItemId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{c.name}</span>
                      {c.unavailable && (
                        <span className="block text-xs font-medium text-destructive">{t("Not available")}</span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        aria-label={t("Remove one {name}", { name: c.name })}
                        disabled={qty <= 0}
                        onClick={() =>
                          setComboQty((prev) => ({
                            ...prev,
                            [c.componentItemId]: Math.max(0, (prev[c.componentItemId] ?? 0) - 1),
                          }))
                        }
                      >
                        <Minus className="h-4 w-4" />
                      </Button>
                      <span className="w-8 text-center text-sm tabular-nums" aria-label={t("Quantity")}>{qty}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        aria-label={t("Add one {name}", { name: c.name })}
                        disabled={c.unavailable || comboTotal >= (item.comboMaxSelect ?? 0)}
                        onClick={() =>
                          setComboQty((prev) => ({
                            ...prev,
                            [c.componentItemId]: (prev[c.componentItemId] ?? 0) + 1,
                          }))
                        }
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-foreground">{t("Diner")}</h3>
          <div className="grid grid-cols-[7rem_1fr] gap-2">
            <Input
              type="number"
              inputMode="numeric"
              min="1"
              max="99"
              placeholder={t("Seat (optional)")}
              value={seatInput}
              onChange={(e) => setSeatInput(e.target.value)}
              aria-label={t("Seat (optional)")}
            />
            <Input
              placeholder={t("Allergy note (optional)")}
              maxLength={500}
              value={allergyInput}
              onChange={(e) => setAllergyInput(e.target.value)}
              aria-label={t("Allergy note (optional)")}
            />
          </div>
        </div>
        {groups.map((group) => (
          <div
            key={group.id}
            role="group"
            aria-label={group.name}
            className="flex flex-col gap-2"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-foreground">{group.name}</h3>
              <span className="text-xs text-muted-foreground">
                {group.maxSelect === 1 ? t("Choose 1") : t("Choose up to {maxSelect}", { maxSelect: group.maxSelect })}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {group.modifiers.map((mod) => {
                const isSelected = selected[group.id]?.has(mod.id) ?? false;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggle(group.id, mod.id, group.maxSelect)}
                    className={cn(
                      "flex items-center justify-between rounded-lg border px-3 py-2 text-sm transition-colors",
                      isSelected
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border hover:bg-secondary",
                    )}
                  >
                    <span>{mod.name}</span>
                    {Number(mod.priceAdjustment) > 0 && (
                      <span className="text-xs text-muted-foreground">
                        +{formatPrice(mod.priceAdjustment)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <DialogFooter>
        <PauseBadge label={pauseLabel} />
        <Button disabled={!!pauseLabel} onClick={handleConfirm}>{t("Add to cart")}</Button>
      </DialogFooter>
    </>
  );
}

export function ModifierPickerDialog({
  item,
  pauseLabel,
  formatPrice,
  open,
  onOpenChange,
  onConfirm,
  allowCustom = false,
}: {
  item: PickerItem | null;
  pauseLabel?: string;
  formatPrice?: (amount: number | string) => string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (modifierIds: string[], modifierLabel: string, portion?: Portion, weightGrams?: number, diner?: DinerAssignment, weighing?: Weighing, comboSelections?: { componentItemId: string; quantity: number }[]) => void;
  allowCustom?: boolean;
}) {
  const fmt = useStaffFormat();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {item && (
          <ModifierPickerBody
            key={item.id}
            item={item}
            pauseLabel={pauseLabel}
            formatPrice={formatPrice ?? fmt.currency}
            allowCustom={allowCustom}
            onConfirm={(modifierIds, label, portion, weightGrams, diner, weighing, comboSelections) => {
              onConfirm(modifierIds, label, portion, weightGrams, diner, weighing, comboSelections);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
