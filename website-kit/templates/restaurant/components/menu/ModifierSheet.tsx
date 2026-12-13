"use client";

import { useMemo, useState } from "react";
import { money } from "@/lib/business";
import type { LiveMenuItem } from "@/lib/orderRestro";

export type ModifierGroup = NonNullable<LiveMenuItem["modifierGroups"]>[number];

/**
 * Choose modifiers for one dish before it goes on the order. Group rules
 * (required / min / max) mirror the POS picker; the server re-validates
 * and re-prices everything at order time.
 */
export function ModifierSheet({
  name,
  basePrice,
  groups,
  onClose,
  onConfirm,
}: {
  name: string;
  basePrice: number | null;
  groups: ModifierGroup[];
  onClose: () => void;
  onConfirm: (modifierIds: string[]) => void;
}) {
  const [sel, setSel] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const g of groups) {
      const defaults = g.modifiers.filter((m) => m.isDefault).map((m) => m.id);
      const cap = g.maxSelect === 1 ? 1 : g.maxSelect > 0 ? g.maxSelect : defaults.length;
      init[g.id] = defaults.slice(0, cap);
    }
    return init;
  });

  const toggle = (g: ModifierGroup, modId: string) => {
    setSel((prev) => {
      const cur = prev[g.id] ?? [];
      if (g.maxSelect === 1) return { ...prev, [g.id]: [modId] };
      if (cur.includes(modId)) return { ...prev, [g.id]: cur.filter((x) => x !== modId) };
      if (g.maxSelect > 0 && cur.length >= g.maxSelect) return prev;
      return { ...prev, [g.id]: [...cur, modId] };
    });
  };

  const chosen = useMemo(
    () => groups.flatMap((g) => sel[g.id] ?? []),
    [groups, sel],
  );
  const extra = useMemo(
    () =>
      chosen.reduce((sum, id) => {
        for (const g of groups) {
          const m = g.modifiers.find((x) => x.id === id);
          if (m) return sum + (Number(m.priceAdjustment) || 0);
        }
        return sum;
      }, 0),
    [chosen, groups],
  );
  const valid = groups.every((g) => {
    const n = sel[g.id]?.length ?? 0;
    return n >= g.minSelect && (g.maxSelect === 0 || n <= g.maxSelect);
  });
  const total = (basePrice ?? 0) + extra;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={name}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-charcoal/50" />
      <div className="relative flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-4 p-5 pb-3">
          <div>
            <h3 className="text-[17px] font-semibold text-charcoal">{name}</h3>
            {basePrice != null && <p className="text-[13px] text-muted">{money(basePrice)}</p>}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-charcoal/15 text-[15px] text-charcoal"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-2">
          {groups.map((g) => (
            <fieldset key={g.id} className="border-t border-charcoal/10 py-4">
              <legend className="text-[13px] font-semibold uppercase tracking-[0.12em] text-charcoal">
                {g.name}
                {g.isRequired || g.minSelect > 0 ? (
                  <span className="ml-2 normal-case tracking-normal text-orange">
                    {g.minSelect > 1 ? `Choose at least ${g.minSelect}` : "Required"}
                    {g.maxSelect > 1 ? ` · up to ${g.maxSelect}` : ""}
                  </span>
                ) : g.maxSelect > 1 ? (
                  <span className="ml-2 normal-case tracking-normal text-muted">Up to {g.maxSelect}</span>
                ) : null}
              </legend>
              <div className="mt-2 flex flex-col">
                {g.modifiers.map((m) => {
                  const checked = (sel[g.id] ?? []).includes(m.id);
                  const adj = Number(m.priceAdjustment) || 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role={g.maxSelect === 1 ? "radio" : "checkbox"}
                      aria-checked={checked}
                      onClick={() => toggle(g, m.id)}
                      className="flex min-h-11 items-center justify-between gap-3 py-2 text-left"
                    >
                      <span className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`flex h-5 w-5 shrink-0 items-center justify-center border text-[12px] font-bold ${
                            g.maxSelect === 1 ? "rounded-full" : "rounded"
                          } ${checked ? "border-orange bg-orange text-white" : "border-charcoal/30 text-transparent"}`}
                        >
                          ✓
                        </span>
                        <span className="text-[15px] text-charcoal">{m.name}</span>
                      </span>
                      {adj !== 0 && (
                        <span className="text-[13px] text-muted">
                          {adj > 0 ? `+${money(adj)}` : money(adj)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>

        <div className="border-t border-charcoal/10 p-5 pt-4">
          <button
            type="button"
            disabled={!valid}
            onClick={() => onConfirm(chosen)}
            className="w-full rounded-xl bg-orange px-6 py-3.5 text-[14px] font-bold uppercase tracking-[0.1em] text-white transition-colors hover:bg-[#e55f00] disabled:cursor-not-allowed disabled:bg-charcoal/30"
          >
            Add to order · {money(total)}
          </button>
        </div>
      </div>
    </div>
  );
}
