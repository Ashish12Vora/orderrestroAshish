"use client";

import { kitchenProgress, type PaymentMethodDto } from "@estiasipos-restaurant/types";
import { ArrowLeft, CheckCircle2, ChefHat, Pencil, Printer, QrCode } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryError } from "@/components/ui/query-error";
import { OnlinePayment } from "@/components/pos/online-payment";
import { TerminalPayment } from "@/components/pos/terminal-payment";
import { VivaTerminalPayment } from "@/components/pos/viva-terminal-payment";
import { BillShareDialog } from "@/components/pos/bill-share-dialog";
import { BillSplitEditor } from "@/components/pos/bill-split-editor";
import { PaymentMethodButtons } from "@/components/pos/payment-method-buttons";
import { CustomerPicker } from "@/components/pos/customer-picker";
import type { Customer } from "@/hooks/use-customers";
import { lookupGiftCard } from "@/hooks/use-gift-cards";
import { CancelOrderDialog, useCanCancelOrders } from "@/components/orders/cancel-order-dialog";
import { EditBillDialog } from "@/components/orders/edit-bill-dialog";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import {
  useBillPreview,
  useCheckoutOrder,
  useOrder,
  useOrderSplit,
  type BillPreview,
  type CheckoutResult,
  type CreatedOrder,
} from "@/hooks/use-orders";
import { usePrintKot, usePrintOrderUsb, type PrintJobResult } from "@/hooks/use-print";
import { useDisplaySettings } from "@/hooks/use-settings";
import { api, ApiError } from "@/lib/api";
import { discountSummary, parseMoney, planPayment } from "@/lib/bill";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { publishDisplay } from "@/lib/customer-display";
import { playPaymentReceived } from "@/lib/celebrate";
import { buildUpiUri } from "@/lib/upi";
import { QRCodeSVG } from "qrcode.react";
import { canPrintOnDevice } from "@/lib/device-print";
import { openKotPrint, openReceiptPrint } from "@/lib/print";
import { round2 } from "@/lib/pricing-preview";
import { useI18n } from "@/lib/i18n/context";

// IRIS is offered next to card because Greek EFTPOS operators must accept an
// account-to-account rail next to card payment (A.1147/2025). It is reported
// to myDATA as payment type 8.
const METHODS: PaymentMethodDto[] = ["CASH", "CARD", "IRIS", "UPI", "OTHER"];

const KITCHEN_LABEL: Record<string, string> = {
  NEW: "pos.kitchen.new",
  ACCEPTED: "pos.kitchen.accepted",
  PREPARING: "pos.kitchen.preparing",
  READY: "pos.kitchen.ready",
  SERVED: "pos.kitchen.served",
};

/** Re-evaluates a value after the user has stopped changing it for `ms`. */
function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function CheckoutPanel({
  order: orderSnapshot,
  branchId,
  initialCustomer = null,
  onDone,
}: {
  order: CreatedOrder;
  branchId: string | null;
  initialCustomer?: Customer | null;
  onDone: () => void;
}) {
  // The order passed in is a snapshot from when it was sent; the live copy
  // carries edits (removed lines, new totals), payments already taken, the
  // kitchen's progress, and a cancel/pay by someone else.
  const { t } = useI18n();
  const { data: live } = useOrder(branchId, orderSnapshot.id);
  const order: CreatedOrder = live
    ? {
        ...orderSnapshot,
        subtotal: live.subtotal,
        taxAmount: live.taxAmount,
        totalAmount: live.totalAmount,
        status: live.status,
      }
    : orderSnapshot;
  const [method, setMethod] = useState<PaymentMethodDto>("CASH");
  const [amountText, setAmountText] = useState("");
  // The cashier enters either a percentage or a fixed cash amount; the server
  // prices both the same way (and enforces the cap and the reason rule).
  const [discountMode, setDiscountMode] = useState<"PERCENT" | "FLAT">("PERCENT");
  const [discountValue, setDiscountValue] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [tipAmount, setTipAmount] = useState("0");
  const [pointsToRedeem, setPointsToRedeem] = useState("0");
  const [giftCardCode, setGiftCardCode] = useState("");
  const [giftCardBalance, setGiftCardBalance] = useState<number | null>(null);
  const [checkingGiftCard, setCheckingGiftCard] = useState(false);
  const [splitCount, setSplitCount] = useState("1");
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const checkout = useCheckoutOrder(branchId);
  const { note, clear: clearNote, toast } = useNoteToast();
  const canCancelRole = useCanCancelOrders();
  const { data: me } = useCurrentUser();
  const canEditRole = hasPermission(me?.user, "orders.edit");
  const canDiscount = hasPermission(me?.user, "discounts.apply");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [shareOrderId, setShareOrderId] = useState<string | null>(null);
  // Bill split: the editor open state, and which group (if any) this payment
  // settles. A group selection fills in that group's own balance and pins the
  // checkout to it, so the amount is the guest's share, not the whole bill.
  const [splitOpen, setSplitOpen] = useState(false);
  const [activeSplitGroup, setActiveSplitGroup] = useState<{ id: string; label: string } | null>(null);
  const splitQuery = useOrderSplit(branchId, order.id, order.status === "OPEN");
  const hasSplit = (splitQuery.data?.groups.length ?? 0) > 0;
  const activeGroup = activeSplitGroup
    ? splitQuery.data?.groups.find((g) => g.id === activeSplitGroup.id) ?? null
    : null;
  const phone = canPrintOnDevice();
  const printUsb = usePrintOrderUsb(branchId);
  const printKot = usePrintKot(branchId);
  const onPrinted = (r: PrintJobResult) =>
    r.unsupportedChars?.length
      ? toast.warning(t("pos.checkout.printWarningChars", { chars: r.unsupportedChars.join(" ") }))
      : toast.success(t("pos.checkout.sentToThermal"));
  // First print sends only tickets not yet printed. If they already went out
  // (e.g. a double tap or retry) the server refuses to print a duplicate and we
  // offer an explicit, REPRINT-stamped copy instead.
  const printKotNow = (reprint: boolean) =>
    printKot.mutate(
      { orderId: order.id, reprint },
      {
        onSuccess: (r) => {
          onPrinted(r);
          if (reprint) toast.success(t("pos.checkout.reprintSent"));
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === "ALREADY_PRINTED") {
            toast.info(t("pos.checkout.alreadyPrinted"), {
              action: { label: t("pos.checkout.printReprint"), onClick: () => printKotNow(true) },
            });
            return;
          }
          toast.error(err instanceof Error ? err.message : t("pos.checkout.printKotError"));
        },
      },
    );
  const [completed, setCompleted] = useState<CheckoutResult | null>(null);
  const { data: settings } = useDisplaySettings(branchId);

  // What the guest has typed in, as numbers. Once a payment has been taken the
  // server locks the figures, so these stop mattering (and are not sent).
  const adjustments = useMemo(
    () => ({
      ...(discountMode === "PERCENT"
        ? { discountPercent: Math.min(Number(discountValue) || 0, 100) }
        : { discountFlat: Number(discountValue) || 0 }),
      tipAmount: Number(tipAmount) || 0,
      loyaltyPointsToRedeem: Math.max(0, Math.floor(Number(pointsToRedeem) || 0)),
      couponCode: appliedCoupon || undefined,
    }),
    [discountMode, discountValue, tipAmount, pointsToRedeem, appliedCoupon],
  );
  const settled = useDebounced(adjustments);
  // Once any payment is on the bill the server fixes its figures and refuses
  // further adjustments, so none are sent from then on.
  const hasPayments = (live?.payments.length ?? 0) > 0;

  // The server prices the bill: this is the single source for the figures on
  // screen, on the printed bill, and at checkout.
  const billQuery = useBillPreview(
    branchId,
    order.id,
    hasPayments ? {} : settled,
    order.status === "OPEN",
  );
  const bill: BillPreview | undefined = billQuery.data;
  const locked = (bill?.locked ?? false) || hasPayments;
  const repricing = adjustments !== settled;

  // A coupon is checked when applied, so the bill above only ever sees a valid
  // code (or none) and never drops the happy-hour discount on an error.
  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) return setAppliedCoupon("");
    try {
      // Validate this code on its own before adopting it.
      await api.post(`/orders/${order.id}/bill-preview?branchId=${branchId}`, { couponCode: code });
      setAppliedCoupon(code);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("pos.checkout.couponError"));
    }
  };

  const balance = bill?.balanceDue ?? 0;
  const giftCardApplied = giftCardBalance !== null ? round2(Math.min(giftCardBalance, balance)) : 0;
  // When a split group is selected, the amount being taken is that group's own
  // remaining balance — not the order's. The gift card does not apply to a
  // group payment (it is only debited on the unsplit path server-side), so it
  // is not subtracted here either; otherwise the screen would promise a
  // discount the server will not apply.
  const orderRemaining = round2(balance - giftCardApplied);
  const groupRemaining = activeGroup ? round2(Math.max(activeGroup.balance, 0)) : null;
  const remainingDue = groupRemaining ?? orderRemaining;
  const entered = parseMoney(amountText);
  const plan = planPayment({ remaining: remainingDue, entered, method });
  const split = Math.max(1, Math.floor(Number(splitCount) || 1));

  const checkGiftCard = async () => {
    if (!giftCardCode) return;
    setCheckingGiftCard(true);
    try {
      const card = await lookupGiftCard(branchId, giftCardCode);
      if (!card) {
        toast.error(t("pos.checkout.giftCardNotFound"));
        setGiftCardBalance(null);
        return;
      }
      setGiftCardBalance(Number(card.balance));
    } catch {
      setGiftCardBalance(null);
      toast.error(t("pos.checkout.giftCardCheckError"));
    } finally {
      setCheckingGiftCard(false);
    }
  };

  // What the QR asks the guest to pay: the amount being recorded now.
  const upiAmount = plan.valid ? plan.applied : remainingDue;
  const upiVpa = settings?.restaurant.upiVpa;
  const upiName = settings?.restaurant.upiPayeeName || settings?.restaurant.name;
  const upiUri =
    method !== "UPI" || !upiVpa || !(upiAmount > 0)
      ? null
      : buildUpiUri({
          vpa: upiVpa,
          name: upiName,
          amount: upiAmount,
          note: `Order ${order.id.slice(-6).toUpperCase()}`,
          ref: order.id,
          currency: settings?.restaurant.currency,
        });

  // Mirror the QR to the customer-facing screen while UPI is selected, and
  // clear it again if the cashier switches method.
  useEffect(() => {
    if (completed) return;
    if (upiUri) {
      publishDisplay({ kind: "upi", total: upiAmount, uri: upiUri, payee: upiName || "" });
    }
  }, [upiUri, upiAmount, upiName, completed]);

  // One id per distinct attempt: a retry after a dropped connection (same
  // payload) reuses it, so the server records the payment once.
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const requestIdFor = (payload: unknown) => {
    const key = JSON.stringify(payload);
    if (attempt.current?.key !== key) {
      attempt.current = { key, id: crypto.randomUUID() };
    }
    return attempt.current.id;
  };

  const handleCheckout = () => {
    if (!bill || repricing) return;
    const payments =
      plan.applied > 0
        ? [
            {
              method,
              amount: plan.applied,
              ...(plan.tendered ? { tendered: plan.tendered } : {}),
            },
          ]
        : [];
    // A group payment always records a part of the bill, so it must be allowed
    // to leave the order open; the server forces that too, but sending it keeps
    // the two in step. Gift card / discount adjustments are never sent with it
    // (the server ignores a gift card per group, and a group cannot reshape the
    // bill once the first payment fixed it).
    const splitGroupId = activeGroup?.id;
    const dto = {
      customerId: customer?.id,
      ...(locked || splitGroupId ? {} : settled),
      ...(!locked && !splitGroupId && Number(discountValue) > 0 && discountReason.trim()
        ? { discountReason: discountReason.trim() }
        : {}),
      giftCardCode: !splitGroupId && giftCardBalance !== null ? giftCardCode : undefined,
      payments,
      // Tell the server which amount the button/cashier is charging. The
      // server refuses a mismatch, so the screen can never promise one sum and
      // book another (the "€21.39 shown, €10.69 booked" bug).
      ...(plan.applied > 0 ? { amountToPay: plan.applied } : {}),
      allowPartial: plan.partial || !!splitGroupId || undefined,
      ...(splitGroupId ? { splitGroupId } : {}),
      // Record which equal N-share arrangement a cash/UPI part-payment
      // belonged to, so the next guest's card intent is priced on the shares
      // still outstanding instead of the full balance.
      ...(!splitGroupId && split > 1 ? { equalShareCount: split } : {}),
    };
    checkout.mutate(
      { orderId: order.id, dto: { ...dto, requestId: requestIdFor(dto) } },
      {
        onSuccess: (result) => {
          attempt.current = null;
          setAmountText("");
          // The group's share is now covered (or partly so); drop the selection
          // so the next payment is not silently filed under the same guest.
          setActiveSplitGroup(null);
          // Capture the label before the state is cleared, for the message.
          const paidGroupLabel = activeGroup?.label;
          if (result.settlement.fullyPaid) {
            setCompleted(result);
            publishDisplay({ kind: "paid", total: Number(result.totalAmount), method });
            playPaymentReceived(formatCurrency(result.totalAmount));
            toast.success(t("pos.checkout.paymentRecorded"));
          } else if (result.settlement.splitGroupId) {
            // A group's share was taken but the order stays open: say what the
            // guest's own remaining balance is, not the order's.
            toast.success(
              t("pos.split.groupPaidRecorded", {
                label: paidGroupLabel ?? "",
                paid: formatCurrency(plan.applied),
                due: formatCurrency(result.settlement.splitBalanceAfter ?? 0),
              }),
            );
          } else {
            toast.success(
              t("pos.checkout.partPaymentRecorded", {
                paid: formatCurrency(result.settlement.amountPaid),
                due: formatCurrency(result.settlement.balanceDue),
              }),
            );
          }
        },
        onError: (err) =>
          toast.error(err instanceof ApiError ? err.message : t("pos.checkout.failed")),
      },
    );
  };

  const printBill = () => branchId && openReceiptPrint(order.id, branchId, locked ? {} : settled);
  const printBillThermal = () =>
    printUsb.mutate(
      { orderId: order.id, adjustments: locked ? {} : settled },
      {
        onSuccess: onPrinted,
        onError: (err) =>
          toast.error(err instanceof Error ? err.message : t("pos.checkout.printThermalError")),
      },
    );

  if (completed) {
    const { settlement } = completed;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <StatusNote note={note} onClear={clearNote} className="w-full text-left" />
        <CheckCircle2 className="h-10 w-10 text-success" />
        <p className="text-lg font-semibold text-foreground">
          {t("pos.checkout.orderPaid", { number: order.orderNumber })}
        </p>
        <p className="text-2xl font-semibold tabular-nums text-foreground">
          {formatCurrency(completed.totalAmount)}
        </p>
        {settlement.changeDue > 0 && (
          <p className="rounded-lg bg-success/10 px-4 py-2 text-lg font-semibold tabular-nums text-success">
            {t("pos.checkout.changeDue", { amount: formatCurrency(settlement.changeDue) })}
          </p>
        )}
        {Number(completed.loyaltyDiscountAmount) > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("pos.checkout.pointsRedeemed", { count: completed.loyaltyPointsRedeemed })}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="outline"
            className="h-11"
            onClick={() => branchId && openReceiptPrint(completed.id, branchId)}
          >
            {phone ? t("pos.checkout.printSavePdf") : t("pos.checkout.printReceiptBrowser")}
          </Button>
          <Button
            variant="outline"
            className="h-11"
            disabled={printUsb.isPending}
            onClick={() =>
              printUsb.mutate({ orderId: completed.id, drawer: completed.payments?.some((p) => p.method === "CASH") }, {
                onSuccess: onPrinted,
                onError: (err) =>
                  toast.error(err instanceof Error ? err.message : t("pos.checkout.printThermalError")),
              })
            }
          >
            {printUsb.isPending
              ? t("pos.checkout.printing")
              : phone
                ? t("pos.checkout.bluetoothReceipt")
                : t("pos.checkout.thermalReceipt")}
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setShareOrderId(completed.id)}>
            <QrCode className="h-4 w-4" />
            {t("pos.checkout.shareReceiptQr")}
          </Button>
          <Button className="h-11" onClick={onDone}>{t("pos.checkout.newOrder")}</Button>
        </div>
        <BillShareDialog
          orderId={shareOrderId ?? ""}
          branchId={branchId}
          adjustments={{}}
          open={!!shareOrderId}
          onOpenChange={(o) => !o && setShareOrderId(null)}
        />
      </div>
    );
  }

  // Someone else (another terminal) already closed this bill.
  if (order.status === "CANCELLED" || (order.status === "PAID" && !completed)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <StatusNote note={note} onClear={clearNote} className="w-full text-left" />
        <p className="text-sm font-medium text-foreground">
          {order.status === "CANCELLED"
            ? t("pos.checkout.cancelledInfo", { number: order.orderNumber })
            : t("pos.checkout.alreadyPaidInfo", { number: order.orderNumber })}
        </p>
        <p className="text-xs text-muted-foreground">
          {order.status === "CANCELLED"
            ? t("pos.checkout.cancelledHint")
            : t("pos.checkout.alreadyPaidHint")}
        </p>
        <Button className="h-11" onClick={onDone}>{t("pos.checkout.done")}</Button>
      </div>
    );
  }

  const kitchen = live ? kitchenProgress(live.kots.map((k) => k.status)) : null;
  const paidSoFar = live?.payments ?? [];
  const partialLabel = t("pos.checkout.partialPayment", { amount: formatCurrency(plan.applied) });

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto">
      <StatusNote note={note} onClear={clearNote} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap justify-end gap-2">
          {canEditRole && !locked && (
            <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" />
              {t("pos.checkout.editBill")}
            </Button>
          )}
          {canCancelRole && !locked && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setCancelOpen(true)}
            >
              {t("pos.checkout.cancelOrder")}
            </Button>
          )}
        </div>
        <CancelOrderDialog
          branchId={branchId}
          orderId={order.id}
          orderNumber={order.orderNumber}
          open={cancelOpen}
          onOpenChange={setCancelOpen}
        />
        <EditBillDialog branchId={branchId} orderId={order.id} open={editOpen} onOpenChange={setEditOpen} />
      </div>

      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">
              {t("pos.checkout.orderSent", { number: order.orderNumber })}
            </p>
            {kitchen && (
              <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
                <ChefHat className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                {t(KITCHEN_LABEL[kitchen])}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => branchId && openKotPrint(order.id, branchId)}
          >
            <Printer className="h-4 w-4" />
            {phone ? t("pos.checkout.kotPdf") : t("pos.checkout.kotBrowser")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={printKot.isPending}
            onClick={() => printKotNow(false)}
          >
            <Printer className="h-4 w-4" />
            {printKot.isPending
              ? t("pos.checkout.printing")
              : phone
                ? t("pos.checkout.kotBluetooth")
                : t("pos.checkout.kotThermal")}
          </Button>
          </div>
        </div>
        {!locked && (
          <p className="mt-2 rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
            {t("pos.checkout.payLater")}
          </p>
        )}
      </div>

      {paidSoFar.length > 0 && (
        <div className="rounded-xl border border-border px-3 py-2">
          <p className="text-xs font-medium text-muted-foreground">{t("pos.checkout.paymentsSoFar")}</p>
          <ul className="mt-1 flex flex-col gap-0.5 text-sm">
            {paidSoFar.map((p) => (
              <li key={p.id} className="flex justify-between tabular-nums">
                <span>{p.method}</span>
                <span>{formatCurrency(p.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("pos.checkout.lockedNote")}
          </p>
        </div>
      )}

      <CustomerPicker branchId={branchId} customer={customer} onSelect={setCustomer} />

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="discount">{t("pos.checkout.discount")}</Label>
            <div role="group" aria-label={t("pos.checkout.discountType")} className="flex overflow-hidden rounded-lg border border-border text-xs">
              {(["PERCENT", "FLAT"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={discountMode === m}
                  disabled={locked || !canDiscount}
                  onClick={() => {
                    setDiscountMode(m);
                    setDiscountValue("0");
                  }}
                  className={cn(
                    "min-h-8 px-2.5 font-medium transition-colors disabled:opacity-50",
                    discountMode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary",
                  )}
                >
                  {m === "PERCENT" ? "%" : t("pos.checkout.amount")}
                </button>
              ))}
            </div>
          </div>
          <Input
            id="discount"
            type="number"
            min="0"
            max={discountMode === "PERCENT" ? 100 : undefined}
            inputMode="decimal"
            className="h-11"
            value={discountValue}
            disabled={locked || !canDiscount}
            onChange={(e) => setDiscountValue(e.target.value)}
          />
          {canDiscount && !locked && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("pos.checkout.discountPresets")}>
              {(discountMode === "PERCENT" ? [5, 10, 15, 20] : [10, 20, 50, 100]).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setDiscountValue(String(v))}
                  className="min-h-8 rounded-full border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:bg-secondary"
                >
                  {discountMode === "PERCENT" ? `${v}%` : formatCurrency(v)}
                </button>
              ))}
            </div>
          )}
          {!canDiscount && (
            <p className="text-[11px] text-muted-foreground">{t("pos.checkout.roleNoDiscount")}</p>
          )}
          {canDiscount && !locked && Number(discountValue) > 0 && (
            <Input
              aria-label={t("pos.checkout.discountReason")}
              placeholder={t("pos.checkout.reasonPlaceholder")}
              maxLength={200}
              className="h-9 text-sm"
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
            />
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="tip">{t("pos.checkout.tip")}</Label>
          <Input
            id="tip"
            type="number"
            min="0"
            className="h-11"
            value={tipAmount}
            disabled={locked}
            onChange={(e) => setTipAmount(e.target.value)}
          />
        </div>
      </div>

      {customer && customer.loyaltyPoints > 0 && !locked && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="points">{t("pos.checkout.redeemPoints")}</Label>
            <button
              type="button"
              className="text-xs font-medium text-primary hover:underline"
              onClick={() =>
                setPointsToRedeem(String(Math.min(customer.loyaltyPoints, Math.floor(bill?.totalDue ?? 0))))
              }
            >
              {t("pos.checkout.maxAvailable", { points: customer.loyaltyPoints })}
            </button>
          </div>
          <Input
            id="points"
            type="number"
            min="0"
            max={customer.loyaltyPoints}
            className="h-11"
            value={pointsToRedeem}
            onChange={(e) => setPointsToRedeem(e.target.value)}
          />
        </div>
      )}

      {canDiscount && !locked && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="coupon">{t("pos.checkout.couponOptional")}</Label>
          <div className="flex gap-2">
            <Input
              id="coupon"
              className="h-11"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value)}
              placeholder={t("pos.checkout.couponExample")}
            />
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={!couponInput.trim() && !appliedCoupon}
              onClick={applyCoupon}
            >
              {t("pos.checkout.apply")}
            </Button>
          </div>
        </div>
      )}

      {!locked && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="gift-card">{t("pos.checkout.giftCardOptional")}</Label>
          <div className="flex gap-2">
            <Input
              id="gift-card"
              className="h-11"
              value={giftCardCode}
              onChange={(e) => {
                setGiftCardCode(e.target.value);
                setGiftCardBalance(null);
              }}
              placeholder={t("pos.checkout.giftCardExample")}
            />
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={!giftCardCode || checkingGiftCard}
              onClick={checkGiftCard}
            >
              {checkingGiftCard ? "…" : t("pos.checkout.check")}
            </Button>
          </div>
          {giftCardBalance !== null && (
            <p className="text-xs text-success">
              {t("pos.checkout.giftCardBalance", {
                balance: formatCurrency(giftCardBalance),
                applied: formatCurrency(giftCardApplied),
              })}
            </p>
          )}
        </div>
      )}

      {billQuery.isError && !bill ? (
        <QueryError
          error={billQuery.error}
          what="the bill"
          onRetry={() => void billQuery.refetch()}
          retrying={billQuery.isFetching}
        />
      ) : (
        <>
          {remainingDue > 0 && (
            <div className="flex flex-col gap-2">
              <Label>{t("pos.paymentMethod")}</Label>
              <PaymentMethodButtons methods={METHODS} value={method} onChange={setMethod} />
            </div>
          )}

          {remainingDue > 0 && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="amount">
                {method === "CASH" ? t("pos.checkout.cashReceived") : t("pos.checkout.amountToPayNow")}
              </Label>
              <Input
                id="amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                className="h-12 text-lg tabular-nums"
                value={amountText}
                placeholder={String(remainingDue)}
                onChange={(e) => setAmountText(e.target.value)}
              />
              {plan.valid && plan.change > 0 && (
                <p className="rounded-lg bg-success/10 px-3 py-2 text-base font-semibold tabular-nums text-success" role="status">
                  {t("pos.checkout.changeDue", { amount: formatCurrency(plan.change) })}
                </p>
              )}
              {plan.valid && plan.partial && (
                <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning" role="status">
                  {t("pos.checkout.partPaymentWarning", { amount: formatCurrency(plan.balanceAfter) })}
                </p>
              )}
              {plan.clamped && (
                <p className="text-xs text-muted-foreground" role="status">
                  {t("pos.checkout.clamped", { method, balance: formatCurrency(remainingDue) })}
                </p>
              )}
            </div>
          )}

          {method === "UPI" && remainingDue > 0 && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-white p-4">
              {upiUri ? (
                <>
                  <QRCodeSVG value={upiUri} size={176} level="M" marginSize={1} />
                  <p className="text-xs font-medium text-[#17251d]">
                    {t("pos.checkout.scanUpi", { amount: formatCurrency(upiAmount) })}
                  </p>
                  <p className="text-[11px] text-neutral-500">{t("pos.checkout.alsoOnDisplay")}</p>
                </>
              ) : (
                <p className="text-center text-xs text-neutral-600">
                  {t("pos.checkout.noUpiBefore")}{" "}
                  <Link href="/settings" className="font-medium underline">
                    {t("pos.checkout.noUpiLink")}
                  </Link>
                  {t("pos.checkout.noUpiAfter")}
                </p>
              )}
            </div>
          )}

          {/* Both gateway flows settle a card payment. Showing them while CASH
              (or any non-card) is selected invites the cashier to start a card
              payment for a bill meant to be paid in cash — the money would be
              taken twice. Gate them on the selected method, not just on a
              remaining balance. */}
          {/* A split guest selected above charges only that guest's share: the
              group id rides along so the server creates the intent for the
              group balance, not the whole bill. Without it Stripe would take
              the full amount while the cashier only meant to collect one
              person's part. */}
          {/* IRIS rides the same gateway flows as CARD (rail: IRIS): booking a
              bare payments[{method:"IRIS"}] row on the cashier's word alone used
              to take the money with no settlement confirmation and no AADE
              transaction id, and the settle path filed it as card type 7. */}
          {(method === "CARD" || method === "IRIS") && remainingDue > 0 && (
            <OnlinePayment
              orderId={order.id}
              branchId={branchId}
              splitGroupId={activeGroup?.id}
              rail={method === "IRIS" ? "IRIS" : "CARD"}
              // Without saved groups the "Split between N" box still means
              // pay-one-share: pass N so the intent covers 1/N of the bill
              // instead of the whole balance (the 31-euro-instead-of-15.50 bug).
              equalShareCount={!activeGroup && bill && split > 1 ? split : undefined}
            />
          )}
          {(method === "CARD" || method === "IRIS") && remainingDue > 0 && branchId && (
            <VivaTerminalPayment
              orderId={order.id}
              branchId={branchId}
              splitGroupId={activeGroup?.id}
              rail={method === "IRIS" ? "IRIS" : "CARD"}
              equalShareCount={!activeGroup && bill && split > 1 ? split : undefined}
            />
          )}
          {(method === "CARD" || method === "IRIS") && remainingDue > 0 && branchId && (
            <TerminalPayment
              orderId={order.id}
              branchId={branchId}
              splitGroupId={activeGroup?.id}
              rail={method === "IRIS" ? "IRIS" : "CARD"}
              equalShareCount={!activeGroup && bill && split > 1 ? split : undefined}
            />
          )}

          {/* Bill split. With groups defined, each gets a "pay group" button
              that fills in that guest's balance; the editor reshapes the split
              (until the first payment). Without groups the plain equal-split
              hint stays, as before. */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
            <Label htmlFor="split" className="text-xs text-muted-foreground">
              {t("pos.checkout.splitBetween")}
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="split"
                type="number"
                min="1"
                value={splitCount}
                onChange={(e) => setSplitCount(e.target.value)}
                className="h-8 w-16 text-center"
              />
              <span className="text-xs text-muted-foreground">{t("pos.checkout.guests")}</span>
            </div>
          </div>
          {split > 1 && bill && !activeGroup && (
            <div className="-mt-2 flex flex-col items-center gap-1.5">
              <p className="text-center text-xs text-muted-foreground">
                {t("pos.checkout.splitEach", { amount: formatCurrency(round2(balance / split)) })}
              </p>
              {/* Use it as a shortcut, not just a hint: pre-fills the amount the
                  first guest owes. Records nothing on its own — the payment only
                  happens when the cashier completes it, so the waiter stays in
                  control of each guest's transaction. */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAmountText(round2(balance / split).toFixed(2))}
              >
                {t("pos.checkout.fillSplitEach", { amount: formatCurrency(round2(balance / split)) })}
              </Button>
            </div>
          )}

          {live && live.status === "OPEN" && (
            <div className="flex flex-col gap-2">
              {hasSplit && splitQuery.data && (
                <div className="flex flex-col gap-1.5">
                  {splitQuery.data.groups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={activeGroup?.id === g.id}
                      onClick={() => {
                        setActiveSplitGroup({ id: g.id, label: g.label });
                        // Prefill the exact group balance, formatted the way the
                        // input expects (2 decimals, no thousands separator), so
                        // parseMoney reads it back unchanged.
                        setAmountText(g.balance > 0 ? g.balance.toFixed(2) : "0");
                      }}
                      className={cn(
                        "flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition-colors",
                        activeGroup?.id === g.id
                          ? "border-primary bg-primary/10"
                          : "border-border hover:bg-secondary",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-foreground">{g.label}</span>
                        {g.balance <= 0 && (
                          <span className="shrink-0 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-success">
                            {t("pos.split.paidBadge")}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 tabular-nums font-semibold text-foreground">
                        {formatCurrency(g.balance)}
                      </span>
                    </button>
                  ))}
                  {activeGroup && (
                    <button
                      type="button"
                      className="self-start text-xs font-medium text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        setActiveSplitGroup(null);
                        setAmountText("");
                      }}
                    >
                      {t("pos.split.clearSelection")}
                    </button>
                  )}
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => setSplitOpen((o) => !o)}
              >
                {t("pos.split.editButton")}
              </Button>
            </div>
          )}
        </>
      )}

      {live && live.status === "OPEN" && (
        <BillSplitEditor
          branchId={branchId}
          orderId={order.id}
          open={splitOpen}
          onOpenChange={setSplitOpen}
          onPayGroup={(g) => {
            setActiveSplitGroup({ id: g.id, label: g.label });
            setAmountText(g.balance > 0 ? g.balance.toFixed(2) : "0");
            setSplitOpen(false);
          }}
        />
      )}

      <div className="mt-auto flex flex-col gap-3 border-t border-border pt-4">
        <BillSummary bill={bill} giftCardApplied={giftCardApplied} pending={repricing || billQuery.isFetching} />

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-11 whitespace-normal py-1.5 text-center leading-tight"
            disabled={!bill}
            onClick={printBill}
            title={t("pos.checkout.printBillTitle")}
          >
            <Printer className="h-4 w-4" />
            {phone ? t("pos.checkout.printSavePdf") : t("pos.checkout.printBill")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-11 whitespace-normal py-1.5 text-center leading-tight"
            disabled={!bill || printUsb.isPending}
            onClick={printBillThermal}
            title={t("pos.checkout.printBillThermalTitle")}
          >
            <Printer className="h-4 w-4" />
            {printUsb.isPending
              ? t("pos.checkout.printing")
              : phone
                ? t("pos.checkout.printBillBluetooth")
                : t("pos.checkout.printBillThermal")}
          </Button>
        </div>

      </div>

      {/* Pinned to the bottom of the scrolling panel on phones, so billing is always one tap away. */}
      <div className="sticky bottom-0 z-10 -mx-1 bg-card px-1 pb-1 pt-2 max-lg:border-t max-lg:border-border max-lg:shadow-[0_-8px_12px_-10px_rgba(0,0,0,0.25)]">
        <Button
          className="h-12 w-full text-base"
          disabled={checkout.isPending || !bill || repricing || !plan.valid}
          onClick={handleCheckout}
        >
          {checkout.isPending
            ? t("pos.checkout.processing")
            : plan.partial
              ? partialLabel
              : plan.change > 0
                ? t("pos.checkout.completeWithChange", { amount: formatCurrency(plan.change) })
                : plan.applied > 0
                  ? // Label with the amount that will actually be charged, never
                    // the whole bill: after a part payment `bill.totalDue` still
                    // reads the full total, so labelling with it promised 21.39
                    // while the click booked the remaining 10.69.
                    t("pos.checkout.completeWithTotal", { amount: formatCurrency(plan.applied) })
                  : t("pos.checkout.complete")}
        </Button>
      </div>
      <BillShareDialog
        orderId={shareOrderId ?? ""}
        branchId={branchId}
        adjustments={locked ? {} : settled}
        open={!!shareOrderId}
        onOpenChange={(o) => !o && setShareOrderId(null)}
      />
    </div>
  );
}

// The settlement summary: every figure on the printed bill, in the same order.
function BillSummary({
  bill,
  giftCardApplied,
  pending,
}: {
  bill: BillPreview | undefined;
  giftCardApplied: number;
  pending: boolean;
}) {
  const { t } = useI18n();
  if (!bill) {
    return <p className="text-sm text-muted-foreground">{t("pos.bill.pricing")}</p>;
  }
  const source = bill.couponCode
    ? t("pos.bill.coupon", { code: bill.couponCode })
    : bill.promotionName
      ? bill.promotionName
      : bill.discountType === "FIXED"
        ? t("pos.bill.flatDiscount")
        : null;
  return (
    <div className={pending ? "opacity-70" : undefined} aria-busy={pending}>
      <dl className="flex flex-col gap-1 text-sm">
        <Row label={t("pos.bill.subtotal")} value={formatCurrency(bill.subtotal)} />
        {bill.discountAmount > 0 && (
          <Row
            label={`${t("pos.bill.discount")}${source ? ` (${source})` : ""}`}
            value={`− ${discountSummary(bill.discountPercent, bill.discountAmount, formatCurrency)}`}
            accent
          />
        )}
        <Row label={t("pos.bill.taxIncluded")} value={formatCurrency(bill.taxAmount)} muted />
        {bill.loyaltyDiscountAmount > 0 && (
          <Row
            label={t("pos.bill.loyalty", { points: bill.loyaltyPointsRedeemed })}
            value={`− ${formatCurrency(bill.loyaltyDiscountAmount)}`}
            accent
          />
        )}
        {bill.tipAmount > 0 && <Row label={t("pos.bill.tip")} value={formatCurrency(bill.tipAmount)} />}
        {bill.deliveryFee > 0 && (
          <Row label={t("pos.bill.deliveryFee")} value={formatCurrency(bill.deliveryFee)} />
        )}
      </dl>
      <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
        <span className="text-sm font-medium text-foreground">{t("pos.bill.totalDue")}</span>
        <span className="text-lg font-semibold tabular-nums text-foreground">{formatCurrency(bill.totalDue)}</span>
      </div>
      {bill.amountPaid > 0 && (
        <dl className="mt-1 flex flex-col gap-1 text-sm">
          <Row label={t("pos.bill.paidSoFar")} value={formatCurrency(bill.amountPaid)} />
        </dl>
      )}
      {giftCardApplied > 0 && (
        <Row label={t("pos.bill.giftCard")} value={`− ${formatCurrency(giftCardApplied)}`} accent />
      )}
      <div className="mt-1 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{t("pos.bill.balanceDue")}</span>
        <span className="text-base font-semibold tabular-nums text-foreground">
          {formatCurrency(Math.max(round2(bill.balanceDue - giftCardApplied), 0))}
        </span>
      </div>
    </div>
  );
}

function Row({ label, value, accent, muted }: { label: string; value: string; accent?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={muted ? "text-xs text-muted-foreground" : "text-muted-foreground"}>{label}</dt>
      <dd className={`tabular-nums ${accent ? "text-success" : muted ? "text-xs text-muted-foreground" : "text-foreground"}`}>
        {value}
      </dd>
    </div>
  );
}
