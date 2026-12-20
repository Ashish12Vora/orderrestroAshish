"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useBranch } from "@/hooks/use-branch";
import { api, ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { toast } from "@/lib/toast";

interface Cell {
  itemId: string;
  isActive: boolean;
  price: number;
}
interface Matrix {
  branches: { id: string; name: string }[];
  rows: { category: string; name: string; cells: Record<string, Cell | null> }[];
}

// One list for every location: each item once, with an on/off switch and the price per branch.
// Items are matched across branches by category and name; switching one only changes that branch.
export function BranchAvailabilityDialog() {
  const { t } = useI18n();
  const { branches } = useBranch();
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["menu", "branch-availability"],
    queryFn: () => api.get<Matrix>("/menu/branch-availability"),
    enabled: open,
  });
  const toggle = useMutation({
    mutationFn: ({ branchId, itemId, isActive }: { branchId: string; itemId: string; isActive: boolean }) =>
      api.patch(`/menu/items/${itemId}?branchId=${branchId}`, { isActive }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["menu"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t("Could not update the item")),
  });

  if (branches.length < 2) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm">
            {t("Availability by branch")}
          </Button>
        }
      />
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-auto">
        <DialogHeader>
          <DialogTitle>{t("Availability by branch")}</DialogTitle>
          <DialogDescription>
            {t("Switch an item on or off for each branch. Switching it off hides it from that branch's till, QR menu and kiosk; other branches are not touched.")}
          </DialogDescription>
        </DialogHeader>
        {isLoading || !data ? (
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">{t("Item")}</th>
                  {data.branches.map((b) => (
                    <th key={b.id} scope="col" className="px-3 py-2 font-medium">{b.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={`${row.category}|${row.name}`} className="border-b border-border/50">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      {row.name}
                      <span className="block text-xs font-normal text-muted-foreground">{row.category}</span>
                    </th>
                    {data.branches.map((b) => {
                      const cell = row.cells[b.id];
                      return (
                        <td key={b.id} className="px-3 py-2">
                          {cell ? (
                            <label className="flex items-center gap-2">
                              <Switch
                                aria-label={t("{item} at {branch}", { item: row.name, branch: b.name })}
                                checked={cell.isActive}
                                disabled={toggle.isPending}
                                onCheckedChange={(v) => {
                                  toggle.mutate(
                                    { branchId: b.id, itemId: cell.itemId, isActive: v },
                                    { onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["menu", "branch-availability"] }) },
                                  );
                                }}
                              />
                              <span className="text-xs text-muted-foreground">{cell.price.toFixed(2)}</span>
                            </label>
                          ) : (
                            <span className="text-xs text-muted-foreground">{t("Not on this menu")}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
