"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import { ArrowLeft, CreditCard, Gift, GitMerge, Pencil, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useState } from "react";
import { toast } from "@/lib/toast";
import { AddressesCard } from "@/components/customers/addresses-card";
import { RewardsCard } from "@/components/customers/rewards-card";
import { EditCustomerDialog } from "@/components/customers/edit-customer-dialog";
import { MergeCustomerDialog } from "@/components/customers/merge-customer-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { QueryError } from "@/components/ui/query-error";
import { useBranch } from "@/hooks/use-branch";
import { useCustomer, useDeleteCustomer } from "@/hooks/use-customers";
import { ApiError } from "@/lib/api";

export default function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const { id } = use(params);
  const { branchId } = useBranch();
  const { data: customer, isLoading, isError, error, refetch, isFetching } = useCustomer(branchId, id);
  const router = useRouter();
  const deleteCustomer = useDeleteCustomer(branchId);
  const [isEditing, setIsEditing] = useState(false);
  const [isMerging, setIsMerging] = useState(false);

  if (isError) {
    return <QueryError error={error} what={t("this customer")} onRetry={() => void refetch()} retrying={isFetching} />;
  }
  if (isLoading || !customer) {
    return <Skeleton className="h-96 rounded-2xl" />;
  }

  const onDelete = () => {
    if (!confirm(t("Delete {value}? This cannot be undone.", { value: customer.name ?? t("this customer") }))) return;
    deleteCustomer.mutate(customer.id, {
      onSuccess: () => {
        toast.success(t("{value} deleted", { value: customer.name ?? t("Customer") }));
        router.replace("/customers");
      },
      onError: (err) =>
        toast.error(err instanceof ApiError ? err.message : t("Could not delete customer")),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link
            href="/customers"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t("Customers")}
          </Link>
          <h1 className="mt-2 text-[32px] font-semibold tracking-tight text-foreground">
            {customer.name ?? t("Unnamed customer")}
            {customer.status === "INACTIVE" && <Badge variant="outline" className="ml-3 align-middle text-xs font-normal">{t("Inactive")}</Badge>}
          </h1>
          <p className="text-sm text-muted-foreground">
            {[customer.phone, customer.email, [customer.address, customer.pincode].filter(Boolean).join(" – ")].filter(Boolean).join(" · ") ||
              t("No contact info on file")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
            <Pencil className="h-3.5 w-3.5" />
            {t("Edit")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setIsMerging(true)}>
            <GitMerge className="h-3.5 w-3.5" />
            {t("Merge duplicate profile")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t("Delete")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="flex items-center gap-3 p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-warning/10 text-warning">
            <Star className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("Loyalty points")}</p>
            <p className="text-xl font-semibold tabular-nums text-foreground">
              {customer.loyaltyPoints}
            </p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-success/10 text-success">
            <Gift className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("Store credit")}</p>
            <p className="text-xl font-semibold tabular-nums text-foreground">
              {fmt.currency(customer.walletBalance)}
            </p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("Gift cards")}</p>
            <p className="text-xl font-semibold tabular-nums text-foreground">
              {customer.giftCards.length}
            </p>
          </div>
        </Card>
      </div>

      {customer.allergies && (
        <Card className="p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t("Allergies")}
          </p>
          <p className="mt-1 text-sm text-destructive">{customer.allergies}</p>
        </Card>
      )}

      <RewardsCard branchId={branchId} customerId={customer.id} />
      <AddressesCard branchId={branchId} customerId={customer.id} addresses={customer.addresses ?? []} />

      {customer.giftCards.length > 0 && (
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-[18px] font-medium text-foreground">{t("Gift cards")}</h2>
          <div className="flex flex-col divide-y divide-border">
            {customer.giftCards.map((gc) => (
              <div key={gc.id} className="flex items-center justify-between py-2 text-sm">
                <span className="font-mono text-muted-foreground">{gc.code}</span>
                <span className="font-medium tabular-nums text-foreground">
                  {fmt.currency(gc.balance)} / {fmt.currency(gc.initialValue)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="flex flex-col gap-3 p-5">
        <h2 className="text-[18px] font-medium text-foreground">{t("Order history")}</h2>
        {customer.orders.length > 0 ? (
          <div className="flex flex-col divide-y divide-border">
            {customer.orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="flex flex-col">
                  <span className="font-medium text-foreground">#{o.orderNumber}</span>
                  <Badge variant="secondary" className="mt-0.5 w-fit text-[11px] font-normal">
                    {new Date(o.billedAt).toLocaleDateString(fmt.localeTag)}
                  </Badge>
                </div>
                <span className="font-medium tabular-nums text-foreground">
                  {fmt.currency(o.totalAmount)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">{t("No paid orders yet.")}</p>
        )}
      </Card>

      {isEditing && (
        <EditCustomerDialog
          branchId={branchId}
          customer={customer}
          onClose={() => setIsEditing(false)}
        />
      )}
      {isMerging && (
        <MergeCustomerDialog
          branchId={branchId}
          survivor={customer}
          onClose={() => setIsMerging(false)}
        />
      )}
    </div>
  );
}
