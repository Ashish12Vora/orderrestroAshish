"use client";

import { combineAllergenSummaries } from "@nodedr-restaurant/types";
import { AllergenSummary } from "@/components/allergens/allergen-summary";
import { Check, Minus, Plus } from "lucide-react";
import { PauseBadge } from "@/components/menu/pause-badge";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { KioskMenuItem } from "@/lib/kiosk-api";
import { cn } from "@/lib/utils";
import { KButton, TOUCH } from "./kiosk-ui";

export interface ModifierChoice {
  modifierIds: string[];
  label: string;
  /** sum of priceAdjustment, for the preview total only */
  extra: number;
  /** Recorded net grams for sell-by-weight items. */
  weightGrams?: number;
  grossWeightGrams?: number;
  tareWeightGrams?: number;
  comboSelections?: { componentItemId: string; quantity: number }[];
}

/** Full-screen-ish option picker. Remounted per item (keyed by the parent). */
export function ModifierSheet({
  item,
  pauseLabel,
  priceText,
  onCancel,
  onConfirm,
}: {
  item: KioskMenuItem;
  pauseLabel?: string;
  priceText: (amount: number) => string;
  onCancel: () => void;
  onConfirm: (choice: ModifierChoice) => void;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLElement>("button, [tabindex]:not([tabindex='-1'])")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
      if (e.key !== "Tab" || !dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex]:not([tabindex='-1'])")];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [onCancel]);
  const groups = item.modifierGroups.map((g) => g.modifierGroup);
  const [selected, setSelected] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      groups
        .map((g) => [g.id, g.modifiers.filter((m) => m.isDefault).map((m) => m.id)] as const)
        .filter(([, ids]) => ids.length > 0),
    ),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [weightInput, setWeightInput] = useState("");
  const [grossInput, setGrossInput] = useState("");
  const [tareInput, setTareInput] = useState("");
  // Choice-combo picks: componentItemId -> quantity (the same component
  // can be picked repeatedly until the combo's max total is reached).
  const comboComponents = item.comboComponents ?? [];
  const comboMax = item.comboMaxSelect ?? 0;
  const comboMin = item.comboMinSelect ?? 0;
  const isChoiceCombo = comboMax > 0 && comboComponents.length > 0;
  const [comboQty, setComboQty] = useState<Record<string, number>>({});
  const comboTotal = Object.values(comboQty).reduce((n, q) => n + q, 0);
  const comboSelections = Object.entries(comboQty)
    .filter(([, q]) => q > 0)
    .map(([componentItemId, quantity]) => ({ componentItemId, quantity }));

  const toggle = (groupId: string, modifierId: string, max: number) => {
    setProblem(null);
    setSelected((prev) => {
      const current = prev[groupId] ?? [];
      if (current.includes(modifierId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== modifierId) };
      }
      // A single-choice group swaps; a multi-choice group stops at its max.
      if (max === 1) return { ...prev, [groupId]: [modifierId] };
      if (current.length >= max) return prev;
      return { ...prev, [groupId]: [...current, modifierId] };
    });
  };

  const confirm = () => {
    if (isChoiceCombo && (comboTotal < comboMin || comboTotal > comboMax)) {
      setProblem(t("kiosk.modifiers.pickMin", { min: comboMin, group: item.name }));
      return;
    }
    // Sell-by-weight: collect grams first (gross/tare when given, else
    // net), mirroring the POS picker validation. The server re-validates
    // and prices per kg authoritatively.
    let weight: { weightGrams: number; grossWeightGrams?: number; tareWeightGrams?: number } | undefined;
    if (item.soldByWeight) {
      if (grossInput.trim() !== "") {
        const gross = Number(grossInput);
        const tare = tareInput.trim() === "" ? 0 : Number(tareInput);
        if (
          !Number.isFinite(gross) || gross <= 0 || !Number.isInteger(gross) ||
          !Number.isFinite(tare) || tare < 0 || tare >= gross || !Number.isInteger(tare)
        ) {
          setProblem(t("Enter a weight in grams"));
          return;
        }
        weight = { weightGrams: gross - tare, grossWeightGrams: gross, tareWeightGrams: tare };
      } else {
        const grams = Number(weightInput);
        if (!Number.isFinite(grams) || grams <= 0 || !Number.isInteger(grams)) {
          setProblem(t("Enter a weight in grams"));
          return;
        }
        weight = { weightGrams: grams };
      }
    }
    for (const g of groups) {
      const need = Math.max(g.minSelect, g.isRequired ? 1 : 0);
      if ((selected[g.id]?.length ?? 0) < need) {
        setProblem(t("kiosk.modifiers.pickMin", { min: need, group: g.name }));
        return;
      }
    }
    const chosen = groups.flatMap((g) => g.modifiers.filter((m) => selected[g.id]?.includes(m.id)));
    const picksLabel = comboSelections
      .map(
        (s) =>
          `${s.quantity}× ${comboComponents.find((c) => c.componentItemId === s.componentItemId)?.componentItem.name ?? s.componentItemId}`,
      )
      .join(", ");
    onConfirm({
      modifierIds: chosen.map((m) => m.id),
      label: [chosen.map((m) => m.name).join(", "), picksLabel].filter(Boolean).join(", "),
      extra: chosen.reduce((sum, m) => sum + Number(m.priceAdjustment), 0),
      weightGrams: weight?.weightGrams,
      grossWeightGrams: weight?.grossWeightGrams,
      tareWeightGrams: weight?.tareWeightGrams,
      ...(comboSelections.length > 0 ? { comboSelections } : {}),
    });
  };

  return (
    <div
      ref={dialogRef}
      className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-6"
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
    >
      <div className="flex max-h-full w-full max-w-[44rem] flex-col overflow-hidden rounded-3xl bg-card shadow-2xl">
        <div className="border-b border-border p-6">
          <h2 className="text-[1.75rem] font-bold leading-tight">{item.name}</h2>
          <PauseBadge label={pauseLabel} />
          <p className="text-[1.1rem] text-muted-foreground">{t("kiosk.modifiers.choose")}</p>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          <AllergenSummary information={combineAllergenSummaries([item.allergenInformation, ...Object.values(selected).flat().map(id => groups.flatMap(g => g.modifiers).find(m => m.id === id)?.allergenInformation)])} />
          {item.soldByWeight && (
            <fieldset>
              <legend className="mb-3 text-[1.25rem] font-semibold">{t("Weight (grams)")}</legend>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-[1rem] font-medium">
                  {t("Gross (grams)")}
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="10"
                    value={grossInput}
                    onChange={(e) => { setProblem(null); setGrossInput(e.target.value); }}
                    className="min-h-14 rounded-2xl border-2 border-input bg-background px-4 text-[1.25rem] tabular-nums focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[1rem] font-medium">
                  {t("Tare (grams)")}
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="10"
                    value={tareInput}
                    onChange={(e) => { setProblem(null); setTareInput(e.target.value); }}
                    className="min-h-14 rounded-2xl border-2 border-input bg-background px-4 text-[1.25rem] tabular-nums focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
                  />
                </label>
              </div>
              <label className="mt-3 flex flex-col gap-1 text-[1rem] font-medium">
                {t("Weight (grams)")}
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="10"
                  placeholder="250"
                  value={weightInput}
                  onChange={(e) => { setProblem(null); setWeightInput(e.target.value); }}
                  className="min-h-14 rounded-2xl border-2 border-input bg-background px-4 text-[1.25rem] tabular-nums focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
                />
              </label>
            </fieldset>
          )}
          {isChoiceCombo && (
            <fieldset>
              <legend className="mb-3 flex items-baseline gap-3 text-[1.25rem] font-semibold">
                {item.name}
                <span className="text-[1rem] font-normal text-muted-foreground" aria-live="polite">
                  {comboTotal} · {t("kiosk.modifiers.upTo", { max: comboMax })}
                </span>
              </legend>
              <div className="flex flex-col gap-3">
                {comboComponents.map((c) => {
                  const qty = comboQty[c.componentItemId] ?? 0;
                  return (
                    <div
                      key={c.componentItemId}
                      className="flex items-center justify-between gap-3 rounded-2xl border-2 border-border px-4 py-3"
                    >
                      <span className="text-[1.1rem] font-medium">{c.componentItem.name}</span>
                      <span className="flex shrink-0 items-center gap-2">
                        <KButton
                          variant="secondary"
                          aria-label={t("kiosk.basket.less", { name: c.componentItem.name })}
                          disabled={qty <= 0}
                          onClick={() => {
                            setProblem(null);
                            setComboQty((prev) => ({
                              ...prev,
                              [c.componentItemId]: Math.max(0, (prev[c.componentItemId] ?? 0) - 1),
                            }));
                          }}
                        >
                          <Minus className="h-6 w-6" aria-hidden />
                        </KButton>
                        <span className="w-10 text-center text-[1.25rem] font-semibold tabular-nums">{qty}</span>
                        <KButton
                          variant="secondary"
                          aria-label={t("kiosk.basket.more", { name: c.componentItem.name })}
                          disabled={comboTotal >= comboMax}
                          onClick={() => {
                            setProblem(null);
                            setComboQty((prev) => ({
                              ...prev,
                              [c.componentItemId]: (prev[c.componentItemId] ?? 0) + 1,
                            }));
                          }}
                        >
                          <Plus className="h-6 w-6" aria-hidden />
                        </KButton>
                      </span>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}
          {groups.map((g) => {
            const required = g.isRequired || g.minSelect > 0;
            return (
              <fieldset key={g.id}>
                <legend className="mb-3 flex items-baseline gap-3 text-[1.25rem] font-semibold">
                  {g.name}
                  <span className="text-[1rem] font-normal text-muted-foreground">
                    {required
                      ? t("kiosk.modifiers.required")
                      : g.maxSelect > 1
                        ? t("kiosk.modifiers.upTo", { max: g.maxSelect })
                        : ""}
                  </span>
                </legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {g.modifiers.map((m) => {
                    const on = selected[g.id]?.includes(m.id) ?? false;
                    const adj = Number(m.priceAdjustment);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role={g.maxSelect === 1 ? "radio" : "checkbox"}
                        aria-checked={on}
                        onClick={() => toggle(g.id, m.id, g.maxSelect)}
                        className={cn(
                          "flex touch-manipulation select-none items-center justify-between gap-3 rounded-2xl border-2 px-4 text-left text-[1.1rem] font-medium",
                          "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40",
                          TOUCH,
                          "py-3",
                          on ? "border-primary bg-accent" : "border-border bg-card hover:bg-secondary",
                        )}
                      >
                        <span className="flex items-center gap-3">
                          <span
                            aria-hidden
                            className={cn(
                              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
                              on ? "border-primary bg-primary text-primary-foreground" : "border-input",
                            )}
                          >
                            {on && <Check className="h-4 w-4" />}
                          </span>
                          {m.name}
                        </span>
                        {adj !== 0 && (
                          <span className="tabular-nums text-muted-foreground">
                            {adj > 0 ? "+" : ""}
                            {priceText(adj)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
          {problem && (
            <p role="alert" className="text-[1.1rem] font-semibold text-destructive">
              {problem}
            </p>
          )}
        </div>
        <div className="flex gap-3 border-t border-border p-4">
          <KButton variant="secondary" large onClick={onCancel} className="flex-1">
            {t("kiosk.cancel")}
          </KButton>
          <KButton large disabled={!!pauseLabel} onClick={confirm} className="flex-[2]">
            {t("kiosk.modifiers.add")}
          </KButton>
        </div>
      </div>
    </div>
  );
}
