"use client";

import { useEffect, useState } from "react";
import type { LiveMenuItem } from "@/lib/orderRestro";

export type ComboPick = { componentItemId: string; quantity: number };

type Props = {
  item: LiveMenuItem;
  initial: ComboPick[];
  onConfirm: (picks: ComboPick[]) => void;
  onClose: () => void;
};

/**
 * Choice-combo picker: steppers per component, clamped so the total stays
 * within the combo's min/max. The server re-validates at order time; this
 * just makes a valid pick easy to build. Fixed-recipe combos (maxSelect 0)
 * never reach this sheet.
 */
export default function ComboSheet({ item, initial, onConfirm, onClose }: Props) {
  const components = item.comboComponents ?? [];
  const min = item.comboMinSelect ?? 0;
  const max = item.comboMaxSelect ?? 0;
  const [picks, setPicks] = useState<Record<string, number>>(() =>
    Object.fromEntries(initial.map((p) => [p.componentItemId, p.quantity])),
  );

  const total = Object.values(picks).reduce((s, q) => s + q, 0);
  const valid = total >= min && total <= max;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function bump(id: string, delta: number) {
    setPicks((prev) => {
      const next = { ...prev };
      const qty = Math.max(0, Math.min(50, (next[id] ?? 0) + delta));
      if (qty === 0) delete next[id];
      else next[id] = qty;
      const nextTotal = Object.values(next).reduce((s, q) => s + q, 0);
      // Clamp to the combo max: an over-max pick is refused by the server
      // with an error the visitor should never have to see.
      if (nextTotal > max) return prev;
      return next;
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Choose items for ${item.name}`}
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-display text-[22px] text-charcoal">{item.name}</h3>
            <p className="mt-1 text-[13px] text-muted">
              Choose between {min} and {max} items ({total} picked)
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-full px-3 py-1.5 text-[14px] font-semibold text-charcoal/70 hover:bg-charcoal/5 hover:text-charcoal"
          >
            ✕
          </button>
        </div>

        <ul className="mt-5 flex flex-col gap-2">
          {components.map((c) => {
            const qty = picks[c.componentItemId] ?? 0;
            return (
              <li
                key={c.componentItemId}
                className="flex items-center justify-between gap-3 rounded-xl border border-charcoal/10 px-4 py-3"
              >
                <span className="text-[15px] text-charcoal">
                  {c.componentItem.name}
                  <span className="ml-2 text-[12px] text-muted">{c.componentItem.isVeg ? "Veg" : "Non-veg"}</span>
                </span>
                <span className="flex items-center overflow-hidden rounded-lg bg-charcoal/[0.04]">
                  <button
                    type="button"
                    aria-label={`Remove one ${c.componentItem.name}`}
                    onClick={() => bump(c.componentItemId, -1)}
                    disabled={qty === 0}
                    className="h-8 w-8 text-[16px] font-semibold text-charcoal transition-colors hover:bg-charcoal/10 disabled:opacity-30"
                  >
                    −
                  </button>
                  <span className="w-7 text-center text-[14px] font-semibold tabular-nums">{qty}</span>
                  <button
                    type="button"
                    aria-label={`Add one ${c.componentItem.name}`}
                    onClick={() => bump(c.componentItemId, 1)}
                    disabled={total >= max}
                    className="h-8 w-8 text-[16px] font-semibold text-charcoal transition-colors hover:bg-charcoal/10 disabled:opacity-30"
                  >
                    +
                  </button>
                </span>
              </li>
            );
          })}
        </ul>

        <div className="mt-6 flex items-center justify-between gap-3">
          <p className="text-[13px] text-muted" role="status">
            {valid
              ? "Good — that works for this combo."
              : total < min
                ? `Pick ${min - total} more.`
                : `Too many — remove ${total - max}.`}
          </p>
          <button
            type="button"
            disabled={!valid}
            onClick={() =>
              onConfirm(
                Object.entries(picks)
                  .filter(([, q]) => q > 0)
                  .map(([componentItemId, quantity]) => ({ componentItemId, quantity })),
              )
            }
            className="rounded-lg bg-orange px-5 py-2.5 text-[14px] font-bold uppercase tracking-[0.06em] text-white transition-colors hover:bg-[#e55f00] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Add to order
          </button>
        </div>
      </div>
    </div>
  );
}
