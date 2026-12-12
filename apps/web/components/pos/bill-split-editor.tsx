"use client";

// Splitting a bill between guests who pay separately. The cashier groups the
// order's lines into labelled groups (one guest each) and saves the
// arrangement; the checkout screen then offers a "pay group" button per group
// that fills in that group's pro-rata balance. The order itself stays one sale
// — its total, tax and fiscal document do not change — only who pays which
// slice does (see OrdersService.getOrderSplit on the server).
//
// The editor works on local drafts and only writes on Save (replace-all), so
// moving lines around is free and a half-made arrangement is never stored. Once
// any payment exists the server refuses further edits and the editor goes
// read-only; `canEdit` comes from the server and is honoured here.

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, SplitSquareHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QueryError } from "@/components/ui/query-error";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { useOrder, useOrderSplit, useSaveOrderSplit, type OrderSplit } from "@/hooks/use-orders";
import { ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

/** One group while the cashier is arranging it: a stable local key, the label,
 * and the set of item ids assigned to it. `id` is the server group id once
 * saved (undefined for a group added in this edit). */
interface DraftGroup {
  key: string;
  id?: string;
  label: string;
  note: string;
  itemIds: string[];
}

interface DraftItem {
  id: string;
  name: string;
  quantity: number;
  lineTotal: number;
}

function toDrafts(split: OrderSplit): DraftGroup[] {
  return split.groups.map((g) => ({
    key: g.id,
    id: g.id,
    label: g.label,
    note: g.note ?? "",
    itemIds: [...g.itemIds],
  }));
}

export function BillSplitEditor({
  branchId,
  orderId,
  open,
  onOpenChange,
  onPayGroup,
}: {
  branchId: string | null;
  orderId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fill the checkout with this group's balance and select it for payment. */
  onPayGroup: (group: { id: string; label: string; balance: number }) => void;
}) {
  const { t } = useI18n();
  const { note, clear: clearNote, toast } = useNoteToast();
  const splitQuery = useOrderSplit(branchId, orderId, open);
  const save = useSaveOrderSplit(branchId);
  // The order's live lines (names, amounts) come from the order itself; the
  // split response only carries ids.
  const { data: live } = useOrder(branchId, orderId);

  const items = useMemo<DraftItem[]>(
    () =>
      (live?.items ?? []).map((it) => ({
        id: it.id,
        name: it.nameSnapshot,
        quantity: it.quantity,
        lineTotal: Number(it.lineTotal),
      })),
    [live],
  );

  const [groups, setGroups] = useState<DraftGroup[]>([]);
  const [dirty, setDirty] = useState(false);

  // Adopt the server's arrangement whenever it (re)loads and the cashier has
  // no unsaved edits — otherwise a background refetch would wipe their work.
  // This is the "external system read -> local draft" case the
  // set-state-in-effect rule carves out (same idiom as kiosk-app.tsx and the
  // QR order page): there is no props/state transition to hook into, the data
  // simply arrives asynchronously, so syncing it here is the correct place.
  useEffect(() => {
    if (!splitQuery.data || dirty) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGroups(toDrafts(splitQuery.data));
  }, [splitQuery.data, items, dirty]);

  const canEdit = splitQuery.data?.canEdit ?? false;
  const assigned = useMemo(() => {
    const map = new Map<string, string>(); // itemId -> group key
    for (const g of groups) for (const id of g.itemIds) map.set(id, g.key);
    return map;
  }, [groups]);
  const unassignedItems = items.filter((i) => !assigned.has(i.id));

  const itemTotalByKey = useMemo(() => {
    const totals = new Map<string, number>();
    for (const g of groups) {
      const sum = g.itemIds.reduce((acc, id) => acc + (items.find((i) => i.id === id)?.lineTotal ?? 0), 0);
      totals.set(g.key, Math.round(sum * 100) / 100);
    }
    return totals;
  }, [groups, items]);

  const addGroup = () => {
    const n = groups.length + 1;
    setGroups((prev) => [
      ...prev,
      { key: `new-${crypto.randomUUID()}`, label: t("pos.split.groupDefault", { n }), note: "", itemIds: [] },
    ]);
    setDirty(true);
  };

  const removeGroup = (key: string) => {
    setGroups((prev) => prev.filter((g) => g.key !== key));
    setDirty(true);
  };

  const renameGroup = (key: string, label: string) => {
    setGroups((prev) => prev.map((g) => (g.key === key ? { ...g, label } : g)));
    setDirty(true);
  };

  const toggleItem = (itemId: string, groupKey: string) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.key === groupKey) {
          // Assigning takes the line away from whatever group had it, so a
          // line is always in exactly one group.
          const has = g.itemIds.includes(itemId);
          return { ...g, itemIds: has ? g.itemIds.filter((id) => id !== itemId) : [...g.itemIds, itemId] };
        }
        return { ...g, itemIds: g.itemIds.filter((id) => id !== itemId) };
      }),
    );
    setDirty(true);
  };

  // A group with no lines is only saved when some other group carries the
  // bill; mirror the server's rule here so Save is not offered on a bad draft.
  const anyGroupHasItems = groups.some((g) => g.itemIds.length > 0);
  const valid =
    groups.length > 0 &&
    groups.every((g) => g.label.trim().length > 0) &&
    (anyGroupHasItems || groups.length === 0);

  const handleSave = () => {
    if (!splitQuery.data || !canEdit) return;
    save.mutate(
      {
        orderId,
        dto: {
          groups: groups.map((g) => ({
            id: g.id,
            label: g.label.trim(),
            note: g.note.trim() || undefined,
            itemIds: g.itemIds,
          })),
        },
      },
      {
        onSuccess: () => {
          setDirty(false);
          toast.success(t("pos.split.saved"));
        },
        onError: (err) =>
          toast.error(err instanceof ApiError ? err.message : t("pos.split.saveFailed")),
      },
    );
  };

  if (!open) return null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <SplitSquareHorizontal className="h-4 w-4" aria-hidden />
          {t("pos.split.title")}
        </p>
        <button
          type="button"
          className="text-xs font-medium text-muted-foreground hover:text-foreground"
          onClick={() => onOpenChange(false)}
        >
          {t("pos.split.close")}
        </button>
      </div>
      <StatusNote note={note} onClear={clearNote} />

      {splitQuery.isError ? (
        <QueryError
          error={splitQuery.error}
          what="the split"
          onRetry={() => void splitQuery.refetch()}
          retrying={splitQuery.isFetching}
        />
      ) : !splitQuery.data ? (
        <p className="text-xs text-muted-foreground">{t("pos.split.loading")}</p>
      ) : (
        <>
          {!canEdit && (
            <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
              {t("pos.split.lockedNote")}
            </p>
          )}

          <div className="flex flex-col gap-3">
            {groups.map((g) => {
              const groupTotal = itemTotalByKey.get(g.key) ?? 0;
              const saved = splitQuery.data?.groups.find((x) => x.id === g.id);
              return (
                <div key={g.key} className="rounded-lg border border-border p-2.5">
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={t("pos.split.groupName")}
                      className="h-9 flex-1 text-sm"
                      value={g.label}
                      maxLength={60}
                      disabled={!canEdit}
                      onChange={(e) => renameGroup(g.key, e.target.value)}
                    />
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      {formatCurrency(saved ? saved.balance : groupTotal)}
                    </span>
                    {canEdit && groups.length > 1 && (
                      <button
                        type="button"
                        aria-label={t("pos.split.removeGroup")}
                        className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-destructive"
                        onClick={() => removeGroup(g.key)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {canEdit && (
                    <details className="mt-2 group">
                      <summary className="flex cursor-pointer items-center gap-1 text-xs font-medium text-muted-foreground">
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                        {t("pos.split.assignItems", { count: g.itemIds.length })}
                      </summary>
                      <ul className="mt-2 flex flex-col gap-1">
                        {items.map((item) => {
                          const owner = assigned.get(item.id);
                          const inThis = owner === g.key;
                          const elsewhere = owner !== undefined && owner !== g.key;
                          return (
                            <li key={item.id}>
                              <label
                                className={cn(
                                  "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm",
                                  inThis ? "bg-primary/10" : "hover:bg-secondary",
                                  elsewhere && "opacity-50",
                                )}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <input
                                    type="checkbox"
                                    className="h-4 w-4 shrink-0 rounded border-border"
                                    checked={inThis}
                                    onChange={() => toggleItem(item.id, g.key)}
                                  />
                                  <span className="truncate">
                                    {item.quantity > 1 ? `${item.quantity}× ` : ""}
                                    {item.name}
                                  </span>
                                </span>
                                <span className="shrink-0 tabular-nums text-muted-foreground">
                                  {formatCurrency(item.lineTotal)}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}

                  {!canEdit && saved && (
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>{t("pos.split.itemsTotal", { amount: formatCurrency(saved.groupTotal) })}</span>
                      {saved.paid > 0 && (
                        <span>{t("pos.split.paid", { amount: formatCurrency(saved.paid) })}</span>
                      )}
                    </div>
                  )}

                  {g.id && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2 h-9 w-full"
                      onClick={() => {
                        const groupId = g.id;
                        if (!groupId) return;
                        const balance = saved?.balance ?? groupTotal;
                        onPayGroup({ id: groupId, label: g.label, balance });
                      }}
                    >
                      {t("pos.split.payGroup", { label: g.label, amount: formatCurrency(saved?.balance ?? groupTotal) })}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          {canEdit && (
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={addGroup}
                disabled={groups.length >= 50}
              >
                <Plus className="h-4 w-4" />
                {t("pos.split.addGroup")}
              </Button>

              {unassignedItems.length > 0 && groups.length > 0 && (
                <p className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                  {t("pos.split.unassigned", { count: unassignedItems.length })}
                </p>
              )}

              <Button
                type="button"
                className="h-10"
                onClick={handleSave}
                disabled={!valid || save.isPending}
              >
                {save.isPending ? t("pos.split.saving") : t("pos.split.save")}
              </Button>
            </div>
          )}

          {!canEdit && groups.length === 0 && (
            <p className="text-xs text-muted-foreground">{t("pos.split.noGroups")}</p>
          )}
        </>
      )}
    </div>
  );
}
