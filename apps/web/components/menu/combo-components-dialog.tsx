"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import { Minus, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useComboComponents, useSetComboComponents, type ComboComponent } from "@/hooks/use-combos";
import type { MenuItem } from "@/hooks/use-menu";
import { ApiError } from "@/lib/api";

interface Row {
  componentItemId: string;
  quantity: number;
}

// Keyed by item.id from the parent and only mounted once `existing` has
// loaded — so `rows`'s initial state can come from a lazy useState
// initializer (a pure, one-time read of already-available data) instead of
// an effect + setState, same pattern as ModifierPickerDialog.
function ComboRowsEditor({
  item,
  candidates,
  existing,
  branchId,
  onSaved,
}: {
  item: MenuItem;
  candidates: MenuItem[];
  existing: ComboComponent[];
  branchId: string | null;
  onSaved: () => void;
}) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[]>(() =>
    existing.map((c) => ({ componentItemId: c.componentItemId, quantity: c.quantity })),
  );
  // Fixed recipe: every sale includes the components in their quantities.
  // Customer choice: the buyer picks quantities summing between min and
  // max (the same component may be picked repeatedly); per-row quantities
  // then carry no meaning and are saved as 1.
  const [mode, setMode] = useState<"FIXED" | "CHOICE">(() =>
    item.comboMaxSelect > 0 ? "CHOICE" : "FIXED",
  );
  const [minSelect, setMinSelect] = useState(() => String(item.comboMinSelect));
  const [maxSelect, setMaxSelect] = useState(() => String(item.comboMaxSelect));
  const [formError, setFormError] = useState<string | null>(null);
  const setComponents = useSetComboComponents(branchId, item.id);

  const addRow = () => {
    const firstAvailable = candidates.find((c) => !rows.some((r) => r.componentItemId === c.id));
    if (!firstAvailable) return;
    setRows((prev) => [...prev, { componentItemId: firstAvailable.id, quantity: 1 }]);
  };

  const updateRow = (index: number, patch: Partial<Row>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const removeRow = (index: number) => {
    setRows((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = () => {
    let bounds = { minSelect: 0, maxSelect: 0 };
    if (mode === "CHOICE") {
      const min = Number(minSelect);
      const max = Number(maxSelect);
      if (rows.length === 0) {
        setFormError(t("Add at least one component before saving a customer-choice combo"));
        return;
      }
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1) {
        setFormError(t("Maximum picks must be at least 1"));
        return;
      }
      if (min > max) {
        setFormError(t("Minimum picks cannot be greater than maximum picks"));
        return;
      }
      bounds = { minSelect: min, maxSelect: max };
    }
    setFormError(null);
    setComponents.mutate(
      {
        components:
          mode === "CHOICE" ? rows.map((r) => ({ ...r, quantity: 1 })) : rows,
        ...bounds,
      },
      {
        onSuccess: () => {
          toast.success(t("Combo components saved for {name}", { name: item.name }));
          onSaved();
        },
        onError: (err) =>
          toast.error(err instanceof ApiError ? err.message : t("Could not save combo components")),
      },
    );
  };

  return (
    <>
      <div className="flex flex-col gap-3 py-2">
        <div className="flex gap-2" role="group" aria-label={t("{name} — combo components", { name: item.name })}>
          <Button
            type="button"
            variant={mode === "FIXED" ? "default" : "outline"}
            aria-pressed={mode === "FIXED"}
            className="flex-1"
            onClick={() => { setMode("FIXED"); setFormError(null); }}
          >
            {t("Fixed recipe")}
          </Button>
          <Button
            type="button"
            variant={mode === "CHOICE" ? "default" : "outline"}
            aria-pressed={mode === "CHOICE"}
            className="flex-1"
            onClick={() => { setMode("CHOICE"); setFormError(null); }}
          >
            {t("Customer choice")}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {mode === "FIXED"
            ? t("Every sale includes exactly these components in these quantities.")
            : t("Customers pick components with quantities. The same component can be picked more than once.")}
        </p>
        {mode === "CHOICE" && (
          <div className="flex gap-3">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="combo-min-select">{t("Minimum picks")}</Label>
              <Input
                id="combo-min-select"
                type="number"
                inputMode="numeric"
                min="0"
                value={minSelect}
                onChange={(e) => setMinSelect(e.target.value)}
              />
            </div>
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="combo-max-select">{t("Maximum picks")}</Label>
              <Input
                id="combo-max-select"
                type="number"
                inputMode="numeric"
                min="1"
                value={maxSelect}
                onChange={(e) => setMaxSelect(e.target.value)}
              />
            </div>
          </div>
        )}
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t("No components yet — this item sells as a regular menu item. Add components to make it a combo.")}
          </p>
        )}
        {rows.map((row, index) => {
          const rowName =
            candidates.find((x) => x.id === row.componentItemId)?.name ??
            existing.find((x) => x.componentItemId === row.componentItemId)?.componentItem.name ??
            "";
          return (
          <div key={index} className="flex items-center gap-2">
            <Select
              value={row.componentItemId}
              onValueChange={(v) => v && updateRow(index, { componentItemId: v })}
            >
              <SelectTrigger className="flex-1">
                {/* Explicit label: a bare SelectValue falls back to the raw
                    item id here instead of the selected option's text. */}
                <SelectValue>
                  {(value: string | null) => {
                    const c = candidates.find((x) => x.id === value);
                    if (c) return `${c.name} (${fmt.currency(c.price)})`;
                    const e = existing.find((x) => x.componentItemId === value);
                    return e
                      ? `${e.componentItem.name} (${fmt.currency(e.componentItem.price)})`
                      : "";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {candidates.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} ({fmt.currency(c.price)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {mode === "FIXED" && (
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={t("One fewer {name}", { name: rowName })}
                  onClick={() => updateRow(index, { quantity: Math.max(1, row.quantity - 1) })}
                >
                  <Minus className="h-3 w-3" />
                </Button>
                <span className="w-5 text-center text-sm tabular-nums">{row.quantity}</span>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={t("Add one {name}", { name: rowName })}
                  onClick={() => updateRow(index, { quantity: row.quantity + 1 })}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </div>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              aria-label={t("Remove {name}", { name: rowName })}
              onClick={() => removeRow(index)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
          );
        })}
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={rows.length >= candidates.length}
          onClick={addRow}
        >
          {t("Add component")}
        </Button>
      </div>

      {formError && (
        <p role="alert" className="text-sm font-medium text-destructive">{formError}</p>
      )}

      <DialogFooter>
        <Button disabled={setComponents.isPending} onClick={handleSave}>
          {setComponents.isPending ? t("Saving…") : t("Save combo")}
        </Button>
      </DialogFooter>
    </>
  );
}

export function ComboComponentsDialog({
  branchId,
  item,
  allItems,
  open,
  onOpenChange,
}: {
  branchId: string | null;
  item: MenuItem | null;
  allItems: MenuItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const { data: existing } = useComboComponents(branchId, item?.id ?? null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("{name} — combo components", { name: (item?.name) ?? "" })}</DialogTitle>
        </DialogHeader>

        {item && existing ? (
          <ComboRowsEditor
            key={item.id}
            item={item}
            candidates={allItems.filter((i) => i.id !== item.id)}
            existing={existing}
            branchId={branchId}
            onSaved={() => onOpenChange(false)}
          />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">{t("Loading…")}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
