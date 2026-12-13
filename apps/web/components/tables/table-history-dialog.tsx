"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { QueryError } from "@/components/ui/query-error";
import { useTableOrderHistory } from "@/hooks/use-orders";
import { openEntity } from "@/lib/entity-events";
import type { RestaurantTable } from "@/hooks/use-tables";

// Every bill this table has carried (current + past), newest first.
// Selecting one opens its normal order detail.
export function TableHistoryDialog({
  branchId,
  table,
  open,
  onOpenChange,
}: {
  branchId: string | null;
  table: RestaurantTable;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useTableOrderHistory(open ? branchId : null, open ? table.id : null);
  const orders = data ? data.pages.flat() : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t("Order history")} · {table.name ?? `T${table.number}`}
          </DialogTitle>
        </DialogHeader>
        {isError ? (
          <QueryError
            error={error}
            what={t("this table's orders")}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : isLoading || !orders ? (
          <div className="flex flex-col gap-2 py-2">
            <Skeleton className="h-14 rounded-lg" />
            <Skeleton className="h-14 rounded-lg" />
            <Skeleton className="h-14 rounded-lg" />
          </div>
        ) : orders.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("No orders on this table yet.")}
          </p>
        ) : (
          <>
            <div className="flex max-h-[60dvh] flex-col gap-1 overflow-y-auto">
            {orders.map((order) => (
              <button
                key={order.id}
                type="button"
                className="flex items-start justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-secondary"
                onClick={() => {
                  onOpenChange(false);
                  openEntity("Order", order.id);
                }}
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      #{order.orderNumber}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {order.guestName ?? order.customer?.name ?? t("Walk-in guest")}
                    </span>
                    <Badge
                      variant={order.status === "OPEN" ? "default" : "outline"}
                      className="font-normal"
                    >
                      {fmt.label(order.status)}
                    </Badge>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {order.items
                      .map((i) => `${i.quantity}× ${i.nameSnapshot}`)
                      .join(", ")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {new Date(order.createdAt).toLocaleString(fmt.localeTag)}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-medium tabular-nums">
                  {fmt.currency(order.totalAmount)}
                </span>
              </button>
            ))}
            </div>
            {hasNextPage ? (
              <Button
                variant="outline"
                className="mt-2 w-full"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage ? t("Loading…") : t("Load more")}
              </Button>
            ) : orders.length >= 500 ? (
              <p className="pt-2 text-center text-xs text-muted-foreground">
                {t("Showing the latest 500 orders.")}
              </p>
            ) : null}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
