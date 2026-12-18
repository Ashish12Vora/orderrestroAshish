"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { Bike, Clock, Minus, Pencil, Plus, ShoppingBag, ShoppingCart, Trash2, UtensilsCrossed, X } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";
import { PauseBadge } from "@/components/menu/pause-badge";
import { useI18n } from "@/lib/i18n/context";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cartLineName, type CartLine } from "@/components/pos/cart-line";
import { PhoneCustomerLookup } from "@/components/pos/phone-customer";
import type { Customer } from "@/hooks/use-customers";
import type { RestaurantTable } from "@/hooks/use-tables";
import { subtotalOf } from "@/lib/pricing-preview";

export type PosOrderType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";
export interface DeliveryDetails {
  customerName: string;
  address: string;
  pincode: string;
  phone: string;
}
/** Counter takeaway contact, typed at the till like a delivery address. */
export interface TakeawayDetails {
  customerName: string;
  phone: string;
}

export function CartPanel({
  lines,
  pauseLabels,
  orderType,
  onOrderTypeChange,
  tables,
  tableId,
  onTableChange,
  onIncrement,
  onDecrement,
  onRemove,
  onSubmit,
  isSubmitting,
  existingOrderNumber,
  onViewExistingOrder,
  onCancelAdd,
  existingBill,
  onEditExistingBill,
  openBills,
  selectedBillId,
  onSelectBill,
  checkingTable = false,
  delivery,
  onDeliveryChange,
  takeaway,
  onTakeawayChange,
  dineInPhone,
  onDineInPhoneChange,
  customer,
  onCustomerChange,
  onExplicitCustomerRemove,
  scheduledFor,
  onScheduledForChange,
  branchId = null,
  taxMode = "INCLUSIVE",
  ticketMode = "KDS",
  courses = [],
  onCourseChange,
  onDinerChange,
  onKitchenNoteChange,
}: {
  lines: CartLine[];
  pauseLabels: ReadonlyMap<string, string>;
  orderType: PosOrderType;
  onOrderTypeChange: (type: PosOrderType) => void;
  tables: RestaurantTable[];
  tableId: string;
  onTableChange: (id: string) => void;
  onIncrement: (key: string) => void;
  onDecrement: (key: string) => void;
  onRemove: (key: string) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  existingOrderNumber?: string;
  onViewExistingOrder?: () => void;
  /** Leave add-to-bill mode and return to that bill's checkout view. */
  onCancelAdd?: () => void;
  /** The bill being extended, shown read-only above the new additions. */
  existingBill?: {
    customerName: string | null;
    customerPhone: string | null;
    deliveryAddress: string | null;
    deliveryPincode: string | null;
    totalAmount: string;
    items: { id: string; label: string; detail?: string; lineTotal: string }[];
  } | null;
  /** Open the full Edit bill dialog for the bill being extended. */
  onEditExistingBill?: () => void;
  /** All unpaid bills on the selected table (more than one is possible). */
  openBills?: { id: string; orderNumber: string }[];
  selectedBillId?: string | null;
  onSelectBill?: (id: string) => void;
  /** The table's open bills are still loading - sending now could start a duplicate bill. */
  checkingTable?: boolean;
  delivery: DeliveryDetails;
  onDeliveryChange: Dispatch<SetStateAction<DeliveryDetails>>;
  takeaway: TakeawayDetails;
  onTakeawayChange: Dispatch<SetStateAction<TakeawayDetails>>;
  /** Optional dine-in contact, only used when a customer is identified by phone. */
  dineInPhone: string;
  onDineInPhoneChange: (phone: string) => void;
  /** Customer identified by the typed phone number (attached at order creation). */
  customer: Customer | null;
  onCustomerChange: (customer: Customer | null) => void;
  /** Cashier explicitly removed the identified customer (digits dismissed). */
  onExplicitCustomerRemove?: (digits: string) => void;
  scheduledFor: string;
  onScheduledForChange: (v: string) => void;
  /** Used to look up a returning customer's saved addresses by phone. */
  branchId?: string | null;
  /** EXCLUSIVE branches show a pre-tax-free subtotal: prices are grossed up in addLine. */
  taxMode?: "INCLUSIVE" | "EXCLUSIVE";
  ticketMode?: "KDS" | "BILL_ONLY";
  /** Active branch courses for the per-line course picker (empty = feature off). */
  courses?: { id: string; name: string }[];
  onCourseChange?: (key: string, courseId: string | undefined) => void;
  /** Per-line diner seat/allergy quick-entry (any cart line, not just picker-added ones). */
  onDinerChange?: (
    key: string,
    seatNumber: number | undefined,
    allergyNote: string | undefined,
  ) => void;
  /** Per-line kitchen note quick-entry (any cart line). */
  onKitchenNoteChange?: (key: string, kitchenNote: string | undefined) => void;
}) {
  const fmt = useStaffFormat();
  const { t: translate, t } = useI18n();
  const hasPaused = lines.some((line) => pauseLabels.has(line.menuItemId));
  const subtotal = subtotalOf(lines.map((l) => l.unitPrice * l.quantity));
  // Pincode is optional: address + phone are enough to send the order;
  // the server only applies zone fees/minimums when a pincode is given.
  const deliveryReady =
    orderType !== "DELIVERY" ||
    (delivery.address.trim().length >= 5 && delivery.phone.trim().length >= 6);
  const takeawayReady =
    orderType !== "TAKEAWAY" ||
    takeaway.phone.trim() === "" ||
    takeaway.phone.trim().length >= 6;
  const deliveryTouched = delivery.address !== "" || delivery.pincode !== "" || delivery.phone !== "";
  // Scheduling is opt-in (see the toggle below): the native datetime input
  // stays hidden until asked for, instead of showing its empty
  // "dd-mm-yyyy --:-- --" segments on every ticket.
  const [showSchedule, setShowSchedule] = useState(!!scheduledFor);
  const [minSchedule, setMinSchedule] = useState("");
  const canSubmit =
    lines.length > 0 && !hasPaused && (orderType !== "DINE_IN" || !!tableId) && deliveryReady && takeawayReady && !isSubmitting && !checkingTable;
  // Per-line diner quick-entry draft. Kept local to the panel and committed
  // on Done/Enter/toggle (never per keystroke): committing changes the
  // line key (seat/allergy are part of it), which would remount the row
  // and drop input focus mid-typing.
  const [dinerDraft, setDinerDraft] = useState<{
    key: string;
    seat: string;
    allergy: string;
  } | null>(null);
  // Returns false only when the seat text is invalid, so callers keep the
  // draft open for correction instead of closing/switching away from it.
  const commitDinerDraft = (): boolean => {
    if (!dinerDraft || !onDinerChange) return true;
    const trimmedSeat = dinerDraft.seat.trim();
    let seat: number | undefined;
    if (trimmedSeat !== "") {
      // Full-string validation: parseInt alone would silently accept "2.5"
      // or "3abc" as seats 2/3.
      const parsed = /^\d+$/.test(trimmedSeat)
        ? Number.parseInt(trimmedSeat, 10)
        : NaN;
      if (!Number.isFinite(parsed) || parsed <= 0) {
        toast.error(translate("Enter a seat number"));
        return false;
      }
      seat = parsed;
    }
    onDinerChange(
      dinerDraft.key,
      seat,
      dinerDraft.allergy.trim() || undefined,
    );
    return true;
  };
  const toggleDinerDraft = (line: CartLine) => {
    if (dinerDraft?.key === line.key) {
      if (commitDinerDraft()) setDinerDraft(null);
      return;
    }
    // Switching lines commits the previous draft first so nothing is lost;
    // an invalid seat keeps the previous draft open instead of switching.
    if (!commitDinerDraft()) return;
    setDinerDraft({
      key: line.key,
      seat: line.seatNumber != null ? String(line.seatNumber) : "",
      allergy: line.allergyNote ?? "",
    });
  };

  // Per-line kitchen note draft (committed on Done/Enter/toggle, like the
  // diner draft: committing changes the line key).
  const [noteDraft, setNoteDraft] = useState<{ key: string; text: string } | null>(null);
  const commitNoteDraft = (): boolean => {
    if (!noteDraft || !onKitchenNoteChange) return true;
    onKitchenNoteChange(noteDraft.key, noteDraft.text.trim() || undefined);
    return true;
  };
  const toggleNoteDraft = (line: CartLine) => {
    if (noteDraft?.key === line.key) {
      if (commitNoteDraft()) setNoteDraft(null);
      return;
    }
    if (!commitNoteDraft()) return;
    setNoteDraft({ key: line.key, text: line.kitchenNote ?? "" });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <Tabs value={orderType} onValueChange={(v) => onOrderTypeChange(v as PosOrderType)} className="shrink-0">
        <TabsList className="w-full">
          <TabsTrigger value="TAKEAWAY" className="min-w-0 flex-1 shrink truncate">
            <ShoppingBag className="mr-1.5 h-4 w-4" aria-hidden />
            {translate("Takeaway")}
          </TabsTrigger>
          <TabsTrigger value="DINE_IN" className="min-w-0 flex-1 shrink truncate">
            <UtensilsCrossed className="mr-1.5 h-4 w-4" aria-hidden />
            {translate("Dine-in")}
          </TabsTrigger>
          <TabsTrigger value="DELIVERY" className="min-w-0 flex-1 shrink truncate">
            <Bike className="mr-1.5 h-4 w-4" aria-hidden />
            {translate("Delivery")}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="flex flex-col gap-4">
      {orderType === "DINE_IN" && (
      <div className="flex shrink-0 flex-col gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="pos-table" className="text-xs font-medium text-muted-foreground">
            {translate("Table")}
          </label>
        <Select value={tableId} onValueChange={(v) => onTableChange(v ?? "")}>
          <SelectTrigger id="pos-table" className="w-full">
            <SelectValue placeholder={translate("Select table")}>
              {(value: string | null) => {
                const t = tables.find((table) => table.id === value);
                if (!t) return translate("Select table");
                return `${t.name ?? `Table ${t.number}`}${t.status === "OCCUPIED" ? " (occupied)" : ""}`;
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {tables.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name ?? translate("Table {number}", { number: t.number })} {t.status === "OCCUPIED" ? translate("(occupied)") : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        </div>
        {!existingOrderNumber && (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor="pos-dinein-phone" className="text-xs font-medium text-muted-foreground">
                {translate("Phone (optional)")}
              </label>
              <Input
                id="pos-dinein-phone"
                placeholder={translate("Phone")}
                inputMode="tel"
                value={dineInPhone}
                onChange={(e) => onDineInPhoneChange(e.target.value)}
              />
            </div>
            <PhoneCustomerLookup
              branchId={branchId}
              phone={dineInPhone}
              customer={customer}
              onCustomerChange={onCustomerChange}
              onFillPhone={onDineInPhoneChange}
              onExplicitRemove={onExplicitCustomerRemove}
            />
          </>
        )}
      </div>
      )}

      {orderType === "TAKEAWAY" && (
        <div className="flex shrink-0 flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="pos-takeaway-phone" className="text-xs font-medium text-muted-foreground">
              {translate("Phone")}
            </label>
            <Input
              id="pos-takeaway-phone"
              placeholder={translate("Phone")}
              inputMode="tel"
              value={takeaway.phone}
              onChange={(e) => onTakeawayChange((t) => ({ ...t, phone: e.target.value }))}
            />
          </div>
          {!existingOrderNumber && (
            <PhoneCustomerLookup
              branchId={branchId}
              phone={takeaway.phone}
              customer={customer}
              onCustomerChange={onCustomerChange}
              nameValue={takeaway.customerName}
              // Functional updates: name fill and phone completion can land
              // in the same tap and must compose, not overwrite each other.
              onAutoFillName={(name) => onTakeawayChange((t) => ({ ...t, customerName: name }))}
              onFillPhone={(phone) => onTakeawayChange((t) => ({ ...t, phone }))}
              onExplicitRemove={onExplicitCustomerRemove}
            />
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor="pos-takeaway-name" className="text-xs font-medium text-muted-foreground">
              {translate("Customer name")}
            </label>
            <Input
              id="pos-takeaway-name"
              placeholder={translate("Customer name")}
              value={takeaway.customerName}
              onChange={(e) => onTakeawayChange((t) => ({ ...t, customerName: e.target.value }))}
            />
          </div>
          {takeaway.phone.trim() !== "" && takeaway.phone.trim().length < 6 && (
            <p className="text-xs text-muted-foreground">
              {translate("Add a valid phone number, or leave it blank.")}
            </p>
          )}
        </div>
      )}

      {orderType === "DELIVERY" && (
        <div className="flex shrink-0 flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="pos-phone" className="text-xs font-medium text-muted-foreground">
              {translate("Phone")}
            </label>
            <Input
              id="pos-phone"
              placeholder={translate("Phone")}
              inputMode="tel"
              value={delivery.phone}
              onChange={(e) => onDeliveryChange({ ...delivery, phone: e.target.value })}
            />
          </div>
          {!existingOrderNumber && (
            <PhoneCustomerLookup
              branchId={branchId}
              phone={delivery.phone}
              customer={customer}
              onCustomerChange={onCustomerChange}
              nameValue={delivery.customerName}
              addressValue={delivery.address}
              pincodeValue={delivery.pincode}
              // Functional updates: name fill and address fill can land in
              // the same click and must compose, not overwrite each other.
              onAutoFillName={(name) =>
                onDeliveryChange((d) => ({ ...d, customerName: name }))
              }
              showAddresses
              onPickAddress={(address, pincode) =>
                onDeliveryChange((d) => ({ ...d, address, pincode }))
              }
              onFillPhone={(phone) => onDeliveryChange((d) => ({ ...d, phone }))}
              onExplicitRemove={onExplicitCustomerRemove}
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="pos-delivery-name" className="text-xs font-medium text-muted-foreground">
                {translate("Customer name")}
              </label>
              <Input
                id="pos-delivery-name"
                placeholder={translate("Customer name")}
                value={delivery.customerName}
                onChange={(e) => onDeliveryChange({ ...delivery, customerName: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="pos-pincode" className="text-xs font-medium text-muted-foreground">
                {translate("Pincode")}
              </label>
              <Input
                id="pos-pincode"
                placeholder={translate("Pincode")}
                inputMode="numeric"
                value={delivery.pincode}
                onChange={(e) => onDeliveryChange({ ...delivery, pincode: e.target.value })}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pos-delivery-address" className="text-xs font-medium text-muted-foreground">
              {translate("Delivery address")}
            </label>
            <Input
              id="pos-delivery-address"
              placeholder={translate("Delivery address")}
              value={delivery.address}
              onChange={(e) => onDeliveryChange({ ...delivery, address: e.target.value })}
            />
          </div>
          {deliveryTouched && !deliveryReady && (
            <p className="text-xs text-muted-foreground">
              {delivery.address.trim().length < 5 && delivery.phone.trim().length < 6
                ? translate("Add an address (5+ characters) and phone number (6+) to send this order.")
                : delivery.address.trim().length < 5
                  ? translate("Add an address (5+ characters) to send this order.")
                  : translate("Add a phone number (6+) to send this order.")}
            </p>
          )}
        </div>
      )}

      {orderType !== "DINE_IN" && (
        <div className="flex shrink-0 flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <Clock className="h-4 w-4 text-muted-foreground" aria-hidden />
              {translate("Schedule for later")}
            </span>
            <Switch
              checked={showSchedule}
              onCheckedChange={(v) => {
                setShowSchedule(v);
                if (v) {
                  setMinSchedule(
                    new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
                      .toISOString()
                      .slice(0, 16),
                  );
                }
                if (!v && scheduledFor) onScheduledForChange("");
              }}
              aria-label={translate("Schedule for later")}
            />
          </div>
          {showSchedule && (
            <div className="flex items-center gap-2">
              <Input
                type="datetime-local"
                className="flex-1"
                aria-label={translate("Schedule for later")}
                min={minSchedule}
                value={scheduledFor}
                onChange={(e) => onScheduledForChange(e.target.value)}
              />
              {scheduledFor && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  aria-label={translate("Clear scheduled time")}
                  onClick={() => {
                    onScheduledForChange("");
                    setShowSchedule(false);
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {checkingTable && (
        <p role="status" className="shrink-0 rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
          {translate("Checking this table's open bills…")}
        </p>
      )}
      {openBills && openBills.length > 1 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted-foreground" role="group" aria-label={translate("Open bills on this table")}>
          <span>{translate("{count} open bills here — add to:", { count: openBills.length })}</span>
          {openBills.map((b) => (
            <Button
              key={b.id}
              type="button"
              size="sm"
              variant={b.id === selectedBillId ? "default" : "outline"}
              className="h-7 px-2 text-xs"
              aria-pressed={b.id === selectedBillId}
              onClick={() => onSelectBill?.(b.id)}
            >
              #{b.orderNumber}
            </Button>
          ))}
        </div>
      )}
      {existingOrderNumber && (
        <div className="flex flex-col gap-2 rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
          <div className="flex items-center justify-between gap-2">
            <span>
              {translate("Adding to bill")} <span className="font-medium text-foreground">#{existingOrderNumber}</span>
              {lines.length > 0 && translate(" — new items go on this same bill and fire a new kitchen ticket.")}
            </span>
            {onCancelAdd && (
              <Button type="button" size="sm" variant="outline" className="h-7 shrink-0" onClick={onCancelAdd}>
                {translate("Back to bill")}
              </Button>
            )}
          </div>
          {existingBill && (
            <>
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-medium text-foreground">
                  {existingBill.customerName ?? translate("Walk-in guest")}
                </span>
                {existingBill.customerPhone && <span>{existingBill.customerPhone}</span>}
                {existingBill.deliveryAddress && (
                  <span>
                    · {existingBill.deliveryAddress}
                    {existingBill.deliveryPincode ? ` – ${existingBill.deliveryPincode}` : ""}
                  </span>
                )}
              </p>
              {existingBill.items.length > 0 && (
                <ul className="flex flex-col gap-0.5">
                  {existingBill.items.map((i) => (
                    <li key={i.id} className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate">
                        {i.label}
                        {i.detail ? <span className="text-muted-foreground"> ({i.detail})</span> : null}
                      </span>
                      <span className="shrink-0 tabular-nums">{fmt.currency(Number(i.lineTotal))}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5">
                <span>{translate("Bill total so far")}</span>
                <span className="font-medium tabular-nums text-foreground">
                  {fmt.currency(Number(existingBill.totalAmount))}
                </span>
              </div>
              {onEditExistingBill && (
                <Button type="button" size="sm" variant="outline" className="h-7 w-full" onClick={onEditExistingBill}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  {translate("Edit bill")}
                </Button>
              )}
            </>
          )}
        </div>
      )}

      <div>
        {lines.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <ShoppingCart className="h-8 w-8 opacity-40" />
            <p className="text-sm">{translate("Cart is empty")}</p>
            <p className="text-xs">{translate("Tap a menu item or scan a barcode to add it")}</p>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border">
            {lines.map((line) => {
              const name = cartLineName(line, translate);
              return (
                <div key={line.key} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{name}</p>
                    <PauseBadge label={pauseLabels.get(line.menuItemId)} />
                    {line.modifierLabel && (
                      <p className="text-xs text-muted-foreground">{line.modifierLabel}</p>
                    )}
                    {line.allergyNote ? (
                      <p className="text-xs font-semibold text-destructive">
                        {line.seatNumber != null
                          ? t("ALLERGY — Seat {seat}: {note} — please confirm with server", { seat: line.seatNumber, note: line.allergyNote })
                          : t("ALLERGY: {note} — please confirm with server", { note: line.allergyNote })}
                      </p>
                    ) : line.seatNumber != null ? (
                      <p className="text-xs text-muted-foreground">{t("Seat {number}", { number: line.seatNumber })}</p>
                    ) : null}
                    {onDinerChange && (
                      <div className="mt-0.5">
                        <button
                          type="button"
                          className="text-xs font-medium text-primary hover:underline"
                          aria-expanded={dinerDraft?.key === line.key}
                          onClick={() => toggleDinerDraft(line)}
                        >
                          {translate("Seat & allergy")}
                        </button>
                        {dinerDraft?.key === line.key && (
                          <form
                            className="mt-1 flex flex-col gap-1"
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (commitDinerDraft()) setDinerDraft(null);
                            }}
                          >
                            <div className="flex gap-1">
                              <Input
                                className="h-9 w-24"
                                inputMode="numeric"
                                placeholder={translate("Seat (optional)")}
                                aria-label={translate("Seat (optional)")}
                                value={dinerDraft.seat}
                                onChange={(e) =>
                                  setDinerDraft({ ...dinerDraft, seat: e.target.value })
                                }
                              />
                              <Button type="submit" variant="outline" size="sm" className="h-9 shrink-0">
                                {translate("Done")}
                              </Button>
                            </div>
                            <Input
                              className="h-9"
                              placeholder={translate("Allergy note (optional)")}
                              aria-label={translate("Allergy note (optional)")}
                              value={dinerDraft.allergy}
                              onChange={(e) =>
                                setDinerDraft({ ...dinerDraft, allergy: e.target.value })
                              }
                            />
                          </form>
                        )}
                      </div>
                    )}
                    {onKitchenNoteChange && (
                      <div className="mt-0.5">
                        <button
                          type="button"
                          className="text-xs font-medium text-primary hover:underline"
                          aria-expanded={noteDraft?.key === line.key}
                          onClick={() => toggleNoteDraft(line)}
                        >
                          {line.kitchenNote
                            ? `${translate("Kitchen note")}: ${line.kitchenNote}`
                            : translate("Kitchen note")}
                        </button>
                        {noteDraft?.key === line.key && (
                          <form
                            className="mt-1 flex gap-1"
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (commitNoteDraft()) setNoteDraft(null);
                            }}
                          >
                            <Input
                              className="h-9"
                              maxLength={200}
                              placeholder={translate("Kitchen note (optional)")}
                              aria-label={translate("Kitchen note for {name}", { name: line.name })}
                              value={noteDraft.text}
                              onChange={(e) => setNoteDraft({ ...noteDraft, text: e.target.value })}
                              autoFocus
                            />
                            <Button type="submit" variant="outline" size="sm" className="h-9 shrink-0">
                              {translate("Done")}
                            </Button>
                          </form>
                        )}
                      </div>
                    )}
                    {courses.length > 0 && onCourseChange && (
                      <Select
                        value={line.courseId ?? ""}
                        onValueChange={(v) => onCourseChange(line.key, v || undefined)}
                      >
                        <SelectTrigger className="mt-1 h-8 w-full max-w-40 min-w-0 text-xs" aria-label={translate("Course")}>
                          <SelectValue placeholder={translate("No course")} />
                        </SelectTrigger>
                        <SelectContent>
                          {courses.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <p className="mt-1 text-sm font-medium tabular-nums text-foreground">
                      {fmt.currency(line.unitPrice * line.quantity)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {/* Weighed lines are quantity-1 by construction; the
                        weight itself is the quantity. */}
                    {line.weightGrams == null && (
                      <>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-11 w-11"
                          aria-label={translate("Remove one {name}", { name })}
                          onClick={() => onDecrement(line.key)}
                        >
                          <Minus className="h-4 w-4" />
                        </Button>
                        <span className="w-8 text-center text-sm tabular-nums" aria-label={translate("Quantity")}>{line.quantity}</span>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-11 w-11"
                          aria-label={translate("Add one {name}", { name })}
                          disabled={pauseLabels.has(line.menuItemId)}
                          onClick={() => onIncrement(line.key)}
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 text-muted-foreground hover:text-destructive"
                      aria-label={translate("Delete {name} from cart", { name })}
                      onClick={() => onRemove(line.key)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-3 border-t border-border pt-4">
        {lines.length > 0 && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              {taxMode === "EXCLUSIVE" ? translate("Subtotal (tax added on bill)") : translate("Subtotal (incl. tax)")}
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {fmt.currency(subtotal)}
            </span>
          </div>
        )}
        {hasPaused && <p role="status" className="text-sm text-warning">{t("menu.removePaused")}</p>}
        <Button className="h-11 w-full" disabled={!canSubmit} onClick={onSubmit}>
          {isSubmitting
            ? translate(ticketMode === "BILL_ONLY" ? "Saving bill…" : "Sending to kitchen…")
            : existingOrderNumber
              ? translate(ticketMode === "BILL_ONLY" ? "Add to order & save bill" : "Add to order & send to kitchen")
              : translate(ticketMode === "BILL_ONLY" ? "Save bill" : "Send to kitchen")}
        </Button>
        {onViewExistingOrder && existingOrderNumber && (
          <Button type="button" variant="outline" className="h-11 w-full" onClick={onViewExistingOrder}>{translate("View bill #{existingOrderNumber} & take payment", { existingOrderNumber })}</Button>
        )}
      </div>
    </div>
  );
}
