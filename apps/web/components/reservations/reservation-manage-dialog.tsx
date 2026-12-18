"use client";

import { useStaffFormat, type StaffFormat } from "@/hooks/use-staff-format";
import { useI18n } from "@/lib/i18n/context";
import type { DepositPaymentMethodDto } from "@nodedr-restaurant/types";
import { Check, MessageCircle, Phone, Users, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChannelBadge } from "@/components/orders/channel-badges";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useManagedOrders } from "@/hooks/use-orders";
import {
  useApplyDeposit,
  useRecordDepositPayment,
  useRefundDeposit,
  useSetDeposit,
  useUpdateReservationStatus,
  type Reservation,
} from "@/hooks/use-reservations";
import { cn } from "@/lib/utils";
import { uuid } from "@/lib/uuid";

const DEPOSIT_METHODS: DepositPaymentMethodDto[] = [
  "CASH",
  "CARD",
  "UPI",
  "WALLET",
  "BANK_TRANSFER",
  "OTHER",
];

const when = (fmt: StaffFormat, iso: string) =>
  new Date(iso).toLocaleString(fmt.localeTag, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// Apply the held deposit to an open bill (the money becomes a real Payment
// on that order server-side). Keyed by reservation id from the parent so
// switching bookings mounts a fresh picker. Two-step confirm: applying
// moves the full held amount and cannot be undone from this dialog —
// giving it back afterwards is an order refund.
function DepositApplyRow({
  branchId,
  reservationId,
  heldLabel,
  fmt,
}: {
  branchId: string | null;
  reservationId: string;
  heldLabel: string;
  fmt: StaffFormat;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const applyDeposit = useApplyDeposit(branchId);
  const orders = useManagedOrders(branchId, "active");
  const [orderId, setOrderId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const openOrders = (orders.data ?? []).filter(
    (o) => o.status !== "PAID" && o.status !== "CANCELLED",
  );
  const selected = openOrders.find((o) => o.id === orderId);

  if (orders.isLoading) return null;
  if (openOrders.length === 0)
    return (
      <p className="text-xs text-muted-foreground">
        {t("No open bills to apply this deposit to.")}
      </p>
    );

  return (
    <div className="flex gap-2">
      <select
        className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
        value={orderId}
        onChange={(e) => {
          setOrderId(e.target.value);
          setConfirming(false);
        }}
        aria-label={t("Choose a bill")}
      >
        <option value="">{t("Choose a bill")}</option>
        {openOrders.map((o) => (
          <option key={o.id} value={o.id}>
            #{o.orderNumber} · {fmt.currency(o.totalAmount)}
            {o.table ? ` · ${o.table.name ?? o.table.number}` : ""}
          </option>
        ))}
      </select>
      {confirming ? (
        <>
          <Button
            size="sm"
            disabled={applyDeposit.isPending || !selected}
            onClick={() =>
              selected &&
              applyDeposit.mutate(
                { id: reservationId, orderId: selected.id },
                {
                  onSuccess: () => {
                    toast.success(t("Deposit applied to bill"));
                    void queryClient.invalidateQueries({ queryKey: ["orders"] });
                    setConfirming(false);
                    setOrderId("");
                  },
                  onError: (err) =>
                    toast.error(err instanceof Error ? err.message : t("Something went wrong")),
                },
              )
            }
          >
            {t("Apply {amount} to bill #{orderNumber}?", {
              amount: heldLabel,
              orderNumber: selected?.orderNumber ?? "",
            })}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={applyDeposit.isPending}
            onClick={() => setConfirming(false)}
          >
            {t("Cancel")}
          </Button>
        </>
      ) : (
        <Button size="sm" variant="outline" disabled={!selected} onClick={() => setConfirming(true)}>
          {t("Apply to bill")}
        </Button>
      )}
    </div>
  );
}

// Manage window for a table booking: see who/when, call or WhatsApp the
// guest, and accept / reject / cancel it.
export function ReservationManageDialog({
  branchId,
  reservation,
  open,
  onOpenChange,
}: {
  branchId: string | null;
  reservation: Reservation | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const fmt = useStaffFormat();
  const { t } = useI18n();
  const update = useUpdateReservationStatus(branchId);
  const setDeposit = useSetDeposit(branchId);
  const recordPayment = useRecordDepositPayment(branchId);
  const refundDeposit = useRefundDeposit(branchId);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<DepositPaymentMethodDto>("CASH");
  const [refundAmt, setRefundAmt] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [requestedAmt, setRequestedAmt] = useState("");
  const [attemptKey, setAttemptKey] = useState(() => uuid());
  const r = reservation;
  const depPayments = r?.depositPayments ?? [];
  const depPaid = depPayments
    .filter((p) => p.kind === "PAYMENT")
    .reduce((a, p) => a + Number(p.amount), 0);
  const depRefunded = depPayments
    .filter((p) => p.kind === "REFUND")
    .reduce((a, p) => a + Number(p.amount), 0);
  const depHeld = depPaid - depRefunded;
  const depBlocked =
    !r || r.depositStatus === "APPLIED" || r.depositStatus === "CANCELLED";

  const onDepositError = (err: unknown) =>
    toast.error(err instanceof Error ? err.message : t("Something went wrong"));
  const phone = r?.phone ?? null;
  const waHref =
    r && phone
      ? `https://wa.me/${phone.replace(/[^\d]/g, "")}?text=${encodeURIComponent(
          `Hi ${r.customerName}, this is regarding your table booking for ${r.guestCount} guests on ${when(fmt, r.reservedAt)}.`,
        )}`
      : null;
  const pending = r?.status === "RESERVED";
  const cancellable = r && (r.status === "RESERVED" || r.status === "CONFIRMED");

  const setStatus = (status: "CONFIRMED" | "CANCELLED", done: string) => {
    if (!r) return;
    update.mutate(
      { id: r.id, status },
      {
        onSuccess: () => {
          toast.success(done);
          onOpenChange(false);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : t("Something went wrong")),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {t("Table booking")}
            {r && <ChannelBadge channel={r.channel} />}
          </DialogTitle>
        </DialogHeader>
        {r && (
          <div className="flex flex-col gap-4 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary" className="font-normal">
                {pending ? t("Awaiting acceptance") : fmt.code(r.status)}
              </Badge>
              <span className="flex items-center gap-1">
                <Users className="h-3 w-3" /> {t("{guestCount} guests", { guestCount: r.guestCount })}</span>
              {r.table && <span>{t("· Table")} {r.table.name ?? r.table.number}</span>}
            </div>
            <div className="rounded-lg bg-secondary/40 px-3 py-2">
              <div className="font-medium text-foreground">{when(fmt, r.reservedAt)}</div>
              {r.specialRequests && (
                <p className="mt-1 text-xs text-muted-foreground">{t("Request: {specialRequests}", { specialRequests: r.specialRequests })}</p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("Customer")}
              </div>
              <span className="font-medium text-foreground">{r.customerName}</span>
              {phone ? (
                <>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Phone className="h-4 w-4" /> {phone}
                  </span>
                  <div className="flex gap-2">
                    <a href={`tel:${phone}`} className={cn(buttonVariants({ size: "sm" }), "flex-1")}>
                      <Phone className="mr-1.5 h-4 w-4" /> {t("Call")}
                    </a>
                    <a
                      href={waHref ?? "#"}
                      target="_blank"
                      rel="noreferrer"
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "flex-1")}
                    >
                      <MessageCircle className="mr-1.5 h-4 w-4" /> {t("WhatsApp")}
                    </a>
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">{t("No phone number on file.")}</p>
              )}
            </div>

            <div key={r.id} className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t("Deposit")}
                </span>
                <Badge variant="secondary" className="font-normal">
                  {fmt.code(r.depositStatus)}
                </Badge>
              </div>
              <p className="text-xs tabular-nums text-muted-foreground">
                {t("Requested")} {r.deposit ? fmt.currency(r.deposit) : "—"} · {t("Received")}{" "}
                {fmt.currency(depPaid)} · {t("Held")} {fmt.currency(depHeld)}
              </p>
              {depPayments.length > 0 && (
                <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                  {[...depPayments].reverse().map((p) => (
                    <li key={p.id} className="flex items-center justify-between tabular-nums">
                      <span>
                        {p.kind === "REFUND" ? t("Refund deposit") : t("Record payment")} · {fmt.code(p.method)}
                        {p.reference ? ` · ${p.reference}` : ""}
                        {p.reason ? ` · ${p.reason}` : ""}
                      </span>
                      <span>
                        {p.kind === "REFUND" ? "−" : "+"}
                        {fmt.currency(p.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {!depBlocked && (
                <>
                  <div className="flex gap-2">
                    <Input
                      inputMode="decimal"
                      placeholder={t("Amount")}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      aria-label={t("Amount")}
                    />
                    <select
                      className="rounded-md border border-input bg-background px-2 text-sm"
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as DepositPaymentMethodDto)}
                      aria-label={t("Payment method")}
                    >
                      {DEPOSIT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {fmt.code(m)}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      disabled={recordPayment.isPending || !(Number(payAmount) > 0)}
                      onClick={() =>
                        recordPayment.mutate(
                          { id: r.id, amount: Number(payAmount), method: payMethod, idempotencyKey: attemptKey },
                          {
                            onSuccess: () => {
                              toast.success(t("Deposit payment recorded"));
                              setPayAmount("");
                              setAttemptKey(uuid());
                            },
                            onError: onDepositError,
                          },
                        )
                      }
                    >
                      {t("Record payment")}
                    </Button>
                  </div>
                  {depHeld > 0 && (
                    <div className="flex gap-2">
                      <Input
                        inputMode="decimal"
                        placeholder={t("Amount")}
                        value={refundAmt}
                        onChange={(e) => setRefundAmt(e.target.value)}
                        aria-label={t("Amount")}
                      />
                      <Input
                        placeholder={t("Refund reason")}
                        value={refundReason}
                        onChange={(e) => setRefundReason(e.target.value)}
                        aria-label={t("Refund reason")}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          refundDeposit.isPending ||
                          !(Number(refundAmt) > 0) ||
                          !refundReason.trim()
                        }
                        onClick={() =>
                          refundDeposit.mutate(
                            {
                              id: r.id,
                              amount: Number(refundAmt),
                              method: payMethod,
                              reason: refundReason.trim(),
                              idempotencyKey: attemptKey,
                            },
                            {
                              onSuccess: () => {
                                toast.success(t("Deposit refunded"));
                                setRefundAmt("");
                                setRefundReason("");
                                setAttemptKey(uuid());
                              },
                              onError: onDepositError,
                            },
                          )
                        }
                      >
                        {t("Refund deposit")}
                      </Button>
                    </div>
                  )}
                  {depHeld > 0 && (
                    <DepositApplyRow
                      key={r.id}
                      branchId={branchId}
                      reservationId={r.id}
                      heldLabel={fmt.currency(depHeld)}
                      fmt={fmt}
                    />
                  )}
                  {!r.deposit && (
                    <div className="flex gap-2">
                      <Input
                        inputMode="decimal"
                        placeholder={t("Amount")}
                        value={requestedAmt}
                        onChange={(e) => setRequestedAmt(e.target.value)}
                        aria-label={t("Amount")}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={setDeposit.isPending || !(Number(requestedAmt) > 0)}
                        onClick={() =>
                          setDeposit.mutate(
                            { id: r.id, amount: Number(requestedAmt) },
                            {
                              onSuccess: () => {
                                toast.success(t("Deposit amount saved"));
                                setRequestedAmt("");
                              },
                              onError: onDepositError,
                            },
                          )
                        }
                      >
                        {t("Set requested amount")}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>

            {pending && (
              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  disabled={update.isPending}
                  onClick={() => setStatus("CONFIRMED", t("Booking accepted"))}
                >
                  <Check className="mr-1.5 h-4 w-4" /> {t("Accept booking")}
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  disabled={update.isPending}
                  onClick={() => setStatus("CANCELLED", t("Booking rejected"))}
                >
                  <X className="mr-1.5 h-4 w-4" /> {t("Reject")}
                </Button>
              </div>
            )}
            {cancellable && !pending && (
              <Button
                variant="destructive"
                disabled={update.isPending}
                onClick={() => setStatus("CANCELLED", t("Booking cancelled"))}
              >
                <X className="mr-1.5 h-4 w-4" /> {t("Cancel booking")}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
