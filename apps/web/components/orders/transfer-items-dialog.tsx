"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useOpenOrders } from "@/hooks/use-orders";
import { useI18n } from "@/lib/i18n/context";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusNote, useStatusNote } from "@/components/ui/status-note";
import { api, ApiError } from "@/lib/api";

interface Line { id: string; quantity: number; nameSnapshot: string; lineTotal: string; status?: string }

// Move some of an open bill onto another existing open bill. The server
// enforces the guardrails (both bills open with no payments yet, lines
// the kitchen has not started, at least one item stays behind).
export function TransferItemsDialog({
  branchId,
  orderId,
  items,
  open,
  onOpenChange,
  onTransferred,
}: {
  branchId: string | null;
  orderId: string;
  items: Line[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTransferred: (targetOrderId: string) => void;
}) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const qc = useQueryClient();
  const { note, show, clear } = useStatusNote();
  const [move, setMove] = useState<Record<string, number>>({});
  const [targetId, setTargetId] = useState("");
  const lines = items.filter((i) => i.status !== "CANCELLED");
  const total = lines.reduce((n, l) => n + l.quantity, 0);
  const moving = Object.values(move).reduce((n, q) => n + q, 0);
  const { data: openOrders } = useOpenOrders(open ? branchId : null);
  const targets = (openOrders ?? []).filter(
    (o) => o.id !== orderId && o.type !== "DELIVERY" && o.channel !== "ONLINE",
  );
  const target = targets.find((o) => o.id === targetId);

  const transfer = useMutation({
    mutationFn: () =>
      api.post(`/orders/${orderId}/transfer-items?branchId=${branchId}`, {
        targetOrderId: targetId,
        items: Object.entries(move)
          .filter(([, q]) => q > 0)
          .map(([itemId, quantity]) => ({ itemId, quantity })),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["orders"] });
      void qc.invalidateQueries({ queryKey: ["tables"] });
      setMove({});
      onTransferred(targetId);
    },
    onError: (e) => show("error", e instanceof ApiError ? e.message : t("Could not transfer items")),
  });
  const step = (id: string, d: number, max: number) =>
    setMove((m) => ({ ...m, [id]: Math.min(max, Math.max(0, (m[id] ?? 0) + d)) }));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) clear(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Transfer items")}</DialogTitle>
          <DialogDescription>{t("Choose what moves and which bill receives it. Both bills stay open and are paid on their own.")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="transfer-target">{t("Destination bill")}</Label>
          <Select value={targetId} onValueChange={(v) => setTargetId(v ?? "")}>
            <SelectTrigger id="transfer-target">
              <SelectValue placeholder={t("Destination bill")} />
            </SelectTrigger>
            <SelectContent>
              {targets.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  #{o.orderNumber}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {lines.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="font-medium">{l.nameSnapshot}</span>
                <span className="block text-xs text-muted-foreground">{t("{quantity} on this bill · {formatCurrency}", { quantity: l.quantity, formatCurrency: fmt.currency(l.lineTotal) })}</span>
              </span>
              <span className="flex items-center gap-1">
                <Button type="button" size="icon" variant="outline" aria-label={t("Move one fewer {nameSnapshot}", { nameSnapshot: l.nameSnapshot })} onClick={() => step(l.id, -1, l.quantity)}><Minus className="h-4 w-4" /></Button>
                <span className="w-6 text-center tabular-nums" aria-live="polite">{move[l.id] ?? 0}</span>
                <Button type="button" size="icon" variant="outline" aria-label={t("Move one more {nameSnapshot}", { nameSnapshot: l.nameSnapshot })} onClick={() => step(l.id, 1, l.quantity)}><Plus className="h-4 w-4" /></Button>
              </span>
            </li>
          ))}
        </ul>
        <StatusNote note={note} onClear={clear} />
        <Button
          disabled={transfer.isPending || moving === 0 || moving >= total || !target}
          onClick={() => transfer.mutate()}
        >
          {moving === 0
            ? t("Choose items to move")
            : moving >= total
              ? t("Leave at least one item")
              : target
                ? t("Move {moving} to bill #{orderNumber}", { moving, orderNumber: target.orderNumber })
                : t("Transfer items")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
