"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { BellRing, ChevronLeft, MonitorSmartphone, ShoppingCart, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import { publishDisplay } from "@/lib/customer-display";
import { BranchNotice } from "@/components/layout/branch-notice";
import { CartPanel, type DeliveryDetails, type PosOrderType, type TakeawayDetails } from "@/components/pos/cart-panel";
import { cartLineKey, cartLineName, type CartLine, type ComboSelection, type DinerAssignment, type Portion, type Weighing } from "@/components/pos/cart-line";
import { clearDraft, switchTableDraft, type Drafts } from "@/lib/pos-drafts";
import { CheckoutPanel } from "@/components/pos/checkout-panel";
import { KitchenProgressWidget } from "@/components/pos/kitchen-progress-widget";
import { ModifierPickerDialog } from "@/components/pos/modifier-picker-dialog";
import { EditBillDialog } from "@/components/orders/edit-bill-dialog";
import { PosTablePicker } from "@/components/pos/pos-table-picker";
import { ProductGrid } from "@/components/pos/product-grid";
import { Card } from "@/components/ui/card";
import { useBranch } from "@/hooks/use-branch";
import { useDisplaySettings } from "@/hooks/use-settings";
import type { Customer } from "@/hooks/use-customers";
import { useComboComponents } from "@/hooks/use-combos";
import { useCourses, useMenuItems, type MenuItem } from "@/hooks/use-menu";
import { usePaymentRequests } from "@/hooks/use-payment-requests";
import { phoneDigits } from "@/lib/phone";
import { toInclusivePrice } from "@/lib/pricing-preview";
import { findItemByCode, pushKey, SCAN_MAX_GAP_MS, type ScanBuffer } from "@/lib/pos-scan";
import { useMenuPauseLabels } from "@/hooks/use-menu-pauses";
import { withReportedPauses } from "@/lib/menu-pauses";
import { useQueryClient } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n/context";
import {
  useAddOrderItems,
  useCreateOrder,
  useOpenOrdersForTable,
  useOrder,
  type CreatedOrder,
  type OpenOrder,
} from "@/hooks/use-orders";
import { useFloors, type RestaurantTable } from "@/hooks/use-tables";
import { hasPermission, useCurrentUser } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export default function PosPage() {
  const { branchId } = useBranch();
  return (
    <Suspense fallback={null}>
      {/* Branch-scoped till state (cart, table, customer, active checkout)
          must never survive a branch switch: menu/items/tables/customers
          are all branch-owned, and the server rejects cross-branch ids. */}
      <PosPageInner key={branchId ?? ""} />
    </Suspense>
  );
}

function PosPageInner() {
  const fmt = useStaffFormat();
  const { branchId, isLoading: branchLoading } = useBranch();
  const menu = useMenuItems(branchId);
  const { data: coursesData } = useCourses(branchId);
  const activeCourses = (coursesData ?? []).filter((c) => c.isActive);
  const courseNameById = new Map(activeCourses.map((c) => [c.id, c.name]));
  const queryClient = useQueryClient();
  const { t: translate, t } = useI18n();
  const allItems = menu.data;
  const { data: settings } = useDisplaySettings(branchId);
  const pauseLabels = useMenuPauseLabels(allItems, settings?.restaurant.timezone);
  const taxMode = settings?.branch.taxMode ?? "INCLUSIVE";
  const ticketMode = settings?.branch.ticketMode ?? "KDS";
  const { note, clear: clearNote, toast } = useNoteToast();
  // A guest on a table's QR asking for the bill: cash or card, at the table.
  const { latest: paymentRequest, dismiss: dismissPaymentRequest } = usePaymentRequests(branchId);
  const floorsQuery = useFloors(branchId);
  const floors = floorsQuery.data;
  const tables = floors?.flatMap((f) => f.tables) ?? [];
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const preselectedTableId = searchParams.get("tableId") ?? "";
  const preselectedAddToOrderId = searchParams.get("addToOrder") ?? "";
  const preselectedReorderId = searchParams.get("reorder") ?? "";

  const [lines, setLines] = useState<CartLine[]>([]);
  // One persistent polite live region so desktop cashiers hear cart changes
  // (the mobile-only total previously was the only aria-live on this page).
  const [cartAnnouncement, setCartAnnouncement] = useState("");
  const [orderType, setOrderType] = useState<PosOrderType>(preselectedTableId ? "DINE_IN" : "TAKEAWAY");
  // Last-used order type on this device, so a dine-in/delivery counter
  // doesn't have to switch away from the Takeaway default on every ticket.
  // Applied once on mount; a preselected table from the floor plan wins.
  useEffect(() => {
    if (preselectedTableId) return;
    try {
      const saved = localStorage.getItem("pos-order-type");
      if (saved === "DINE_IN" || saved === "DELIVERY" || saved === "TAKEAWAY") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from device storage, not derived state
        setOrderType(saved);
      }
    } catch {
      return;
    }
  }, [preselectedTableId]);
  const handleOrderTypeChange = (next: PosOrderType) => {
    // A customer identified by one tab's phone must never carry over to a
    // bill of another type typed for a different person.
    setCartCustomer(null);
    setRemovedCustomerDigits(null);
    setOrderType(next);
    try {
      localStorage.setItem("pos-order-type", next);
    } catch {
      return;
    }
  };
  const [delivery, setDelivery] = useState<DeliveryDetails>({ customerName: "", address: "", pincode: "", phone: "" });
  const [takeaway, setTakeaway] = useState<TakeawayDetails>({ customerName: "", phone: "" });
  const [dineInPhone, setDineInPhone] = useState("");
  // Customer identified by the typed phone number at cart stage; attached
  // to the order at creation and handed to checkout already selected.
  const [cartCustomer, setCartCustomer] = useState<Customer | null>(null);
  // Digits whose identified customer the cashier explicitly removed (✕):
  // order creation must skip phone linking for this exact number while
  // keeping it as guest contact detail. Cleared when a customer is
  // (re)attached, on tab switch, and on reset.
  const [removedCustomerDigits, setRemovedCustomerDigits] = useState<string | null>(null);
  const handleCartCustomerChange = (c: Customer | null) => {
    setCartCustomer(c);
    if (c) setRemovedCustomerDigits(null);
  };
  // Set from the create response when the server linked/created a customer
  // the cart-stage lookup had not identified (checkout picker locks then).
  const [createdWithCustomer, setCreatedWithCustomer] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [tableId, setTableIdRaw] = useState(preselectedTableId);
  // Unsent cart per table, so switching tables never moves or loses items.
  const [drafts, setDrafts] = useState<Drafts<CartLine>>({});
  const setTableId = (next: string) => {
    if (next === tableId) return;
    const r = switchTableDraft(drafts, tableId, next, lines);
    setDrafts(r.drafts);
    setLines(r.lines);
    setSelectedBillId(null);
    // Phone identity is scoped to the table draft like the lines are: a
    // customer identified for table A must never ride onto table B's bill
    // when the cashier switches tables before sending.
    setCartCustomer(null);
    setRemovedCustomerDigits(null);
    setDineInPhone("");
    setTableIdRaw(next);
  };
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [pickerItem, setPickerItem] = useState<MenuItem | null>(null);
  // Choice-combo components for the picker (only fetched for combo items).
  const { data: pickerComboComponents } = useComboComponents(
    branchId,
    pickerItem?.isCombo ? pickerItem.id : null,
  );
  const [activeOrder, setActiveOrder] = useState<CreatedOrder | null>(null);
  // "Add items in POS" target: an existing OPEN bill loaded into the cart
  // so menu taps append to it (Edit bill button, or ?addToOrder=<id> from
  // the Orders page). Takes precedence over the dine-in table default.
  const [addTargetId, setAddTargetId] = useState<string | null>(
    preselectedAddToOrderId || null,
  );
  // Reorder source bill (?reorder=<id> from order detail): loaded once into
  // a fresh cart at current prices; the source bill itself is untouched.
  const [reorderSourceId, setReorderSourceId] = useState<string | null>(
    preselectedReorderId || null,
  );
  const [activeCustomer, setActiveCustomer] = useState<OpenOrder["customer"]>(null);
  // True right after "Send to kitchen" so the return actions can say what just happened.
  const [justSent, setJustSent] = useState(false);
  // /pos?tableId=... can change while this page stays mounted.
  const [seenPreselected, setSeenPreselected] = useState(preselectedTableId);
  if (preselectedTableId !== seenPreselected) {
    setSeenPreselected(preselectedTableId);
    if (preselectedTableId && !activeOrder) {
      setOrderType("DINE_IN");
      setTableId(preselectedTableId);
    }
  }
  // Phones show the menu full-screen and the cart/checkout as an overlay; from
  // lg up both sit side by side and this flag is ignored.
  const [cartOpen, setCartOpen] = useState(false);

  // Mirror the cart to the customer-facing display (/customer-display).
  useEffect(() => {
    if (activeOrder) return;
    publishDisplay(
      lines.length === 0
        ? { kind: "idle" }
        : {
            kind: "cart",
            lines: lines.map((l) => ({
              name: l.modifierLabel ? `${cartLineName(l)} (${l.modifierLabel})` : cartLineName(l),
              quantity: l.quantity,
              total: l.unitPrice * l.quantity,
            })),
            subtotal: lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0),
          },
    );
  }, [lines, activeOrder]);

  const createOrder = useCreateOrder(branchId);
  const addOrderItems = useAddOrderItems(branchId);
  const openBillsQuery = useOpenOrdersForTable(
    branchId,
    orderType === "DINE_IN" ? tableId || null : null,
  );
  const existingOrders = openBillsQuery.data;
  // A table can carry several open bills; the user picks which one gets the
  // new items (default: the newest). Until the table's bills are loaded we do
  // not know whether this is a new bill or a new round, so submitting waits.
  const checkingTable =
    orderType === "DINE_IN" && !!tableId && (openBillsQuery.isPending || openBillsQuery.isFetching);
  const { data: addTargetOrder } = useOrder(branchId, addTargetId);
  const existingOrder =
    (addTargetOrder && addTargetOrder.status === "OPEN" ? addTargetOrder : null) ??
    existingOrders?.find((o) => o.id === selectedBillId) ??
    existingOrders?.[0];
  // Full detail of the bill being extended (for the cart banner summary);
  // for plain dine-in bills the light list row has no items/customer detail.
  const { data: existingBillDetail } = useOrder(
    branchId,
    addTargetId ? null : existingOrder?.id ?? null,
  );
  const existingBill =
    addTargetOrder?.status === "OPEN" ? addTargetOrder : existingBillDetail;
  const [editBillOpen, setEditBillOpen] = useState(false);
  const { data: me } = useCurrentUser();
  const canEditBill = hasPermission(me?.user, "orders.edit");
  // Load a bill into the cart for adding (Edit bill -> Add items in POS).
  // Already targeting this bill (the banner's Edit bill shortcut): stay put.
  const enterAddMode = (id: string) => {
    if (id === addTargetId) return;
    setAddTargetId(id);
    setActiveOrder(null);
    setActiveCustomer(null);
    setCreatedWithCustomer(false);
    setJustSent(false);
    setLines([]);
    setCartOpen(false);
  };

  // Adding items to an existing bill: that bill's customer (if any) is the
  // identity — a cart-stage phone match must not attach to it silently.
  const [seenExistingId, setSeenExistingId] = useState(existingOrder?.id ?? "");
  const existingIdNow = existingOrder?.id ?? "";
  if (existingIdNow !== seenExistingId) {
    setSeenExistingId(existingIdNow);
    if (existingIdNow) setCartCustomer(null);
  }

  // If the selected bill no longer exists (e.g. closed by another terminal),
  // clear the selection so we don't silently bill the wrong order.
  useEffect(() => {
    if (selectedBillId && existingOrders && !existingOrders.some((o) => o.id === selectedBillId)) {
      setSelectedBillId(null);
    }
  }, [selectedBillId, existingOrders]);

  // /pos?addToOrder=<id> (deep link from Orders -> Edit bill): load that
  // bill as the add target. Guarded like the preselected-table sync above.
  const [seenAddToOrder, setSeenAddToOrder] = useState(preselectedAddToOrderId);
  if (preselectedAddToOrderId !== seenAddToOrder) {
    setSeenAddToOrder(preselectedAddToOrderId);
    if (preselectedAddToOrderId) {
      setAddTargetId(preselectedAddToOrderId);
      setActiveOrder(null);
      setLines([]);
    }
  }

  // When the add-target bill loads, align the cart to its type/table so the
  // menu and fields match the bill being extended.
  const [syncedAddTargetId, setSyncedAddTargetId] = useState("");
  if (addTargetOrder && addTargetOrder.id !== syncedAddTargetId) {
    setSyncedAddTargetId(addTargetOrder.id);
    if (addTargetOrder.status === "OPEN") {
      setOrderType(addTargetOrder.type as PosOrderType);
      if (addTargetOrder.type === "DINE_IN" && addTargetOrder.tableId) {
        setTableIdRaw(addTargetOrder.tableId);
      }
      setCartCustomer(null);
    }
  }

  // /pos?reorder=<id> (from order detail): rebuild that bill's lines into a
  // fresh cart at current menu prices. Items since deleted/deactivated are
  // skipped (counted in the toast); CUSTOM portions reorder at full price.
  const { data: reorderOrder } = useOrder(branchId, reorderSourceId);
  const [seenReorderParam, setSeenReorderParam] = useState(preselectedReorderId);
  if (preselectedReorderId !== seenReorderParam) {
    setSeenReorderParam(preselectedReorderId);
    if (preselectedReorderId) {
      setReorderSourceId(preselectedReorderId);
      setAddTargetId(null);
      setActiveOrder(null);
    }
  }
  const [syncedReorderId, setSyncedReorderId] = useState("");
  if (reorderOrder && allItems && coursesData !== undefined && reorderOrder.id !== syncedReorderId) {
    setSyncedReorderId(reorderOrder.id);
    const byId = new Map(allItems.map((i) => [i.id, i]));
    let skipped = 0;
    const rebuilt: CartLine[] = [];
    for (const item of reorderOrder.items) {
      const mi = byId.get(item.menuItemId);
      if (!mi || !mi.isActive) {
        skipped++;
        continue;
      }
      const validModIds = new Set(
        mi.modifierGroups.flatMap((g) => g.modifierGroup.modifiers.map((m) => m.id)),
      );
      const modifierIds = item.modifiers
        .map((m) => m.modifierId ?? m.id)
        .filter((id) => validModIds.has(id));
      const modifierTotal = modifierIds.reduce((sum, id) => {
        const mod = mi.modifierGroups
          .flatMap((g) => g.modifierGroup.modifiers)
          .find((m) => m.id === id);
        return sum + (mod ? Number(mod.priceAdjustment) : 0);
      }, 0);
      const portionKind =
        item.portion === "HALF" || item.portion === "FULL" ? item.portion : undefined;
      const base =
        item.weightGrams != null
          ? (Math.round(((Number(mi.weightPricePerKg ?? 0) * item.weightGrams) / 1000) * 100) / 100)
          : portionKind === "HALF" && mi.halfPrice != null
            ? Number(mi.halfPrice)
            : Number(mi.price);
      const courseId =
        item.courseId && activeCourses.some((c) => c.id === item.courseId)
          ? item.courseId
          : (mi.defaultCourseId ?? undefined);
      const comboSelections = item.comboComponents?.map((c) => ({
        componentItemId: c.componentItemId,
        quantity: c.quantity,
      }));
      const rawKey = cartLineKey(
        mi.id,
        modifierIds,
        portionKind ? { kind: portionKind } : undefined,
        courseId,
        item.weightGrams ?? undefined,
        item.seatNumber ?? undefined,
        item.allergyNote ?? undefined,
        item.grossWeightGrams ?? undefined,
        item.tareWeightGrams ?? undefined,
        comboSelections,
        item.kitchenNote ?? undefined,
      );
      const dup = rebuilt.find((l) => l.key === rawKey);
      if (dup && item.weightGrams == null) {
        // Same configuration saved in several rounds: fold into one line.
        dup.quantity += item.quantity;
        continue;
      }
      let lineKey = rawKey;
      if (dup) {
        // Identical re-weighing restored twice: uniquify like addLine.
        const taken = new Set(rebuilt.map((l) => l.key));
        let suffix = 2;
        while (taken.has(lineKey)) {
          lineKey = `${rawKey}#${suffix}`;
          suffix += 1;
        }
      }
      rebuilt.push({
        key: lineKey,
        menuItemId: mi.id,
        name: mi.name,
        unitPrice: toInclusivePrice(base + modifierTotal, Number(mi.taxRatePercent ?? 0), taxMode),
        quantity: item.quantity,
        modifierIds,
        modifierLabel: (() => {
          const modNames = modifierIds
            .map(
              (id) =>
                mi.modifierGroups
                  .flatMap((g) => g.modifierGroup.modifiers)
                  .find((m) => m.id === id)?.name ?? "",
            )
            .filter(Boolean);
          const picks = (item.comboComponents ?? []).map(
            (c) => `${c.quantity}× ${c.nameSnapshot}`,
          );
          const label = [...modNames, ...picks].join(", ");
          return label || undefined;
        })(),
        comboSelections,
        portion: portionKind ? { kind: portionKind } : undefined,
        courseId,
        courseName: courseId ? courseNameById.get(courseId) : undefined,
        weightGrams: item.weightGrams ?? undefined,
        grossWeightGrams: item.grossWeightGrams ?? undefined,
        tareWeightGrams: item.tareWeightGrams ?? undefined,
        seatNumber: item.seatNumber ?? undefined,
        allergyNote: item.allergyNote ?? undefined,
        kitchenNote: item.kitchenNote ?? undefined,
      });
    }
    setLines(rebuilt);
    setOrderType(reorderOrder.type as PosOrderType);
    if (reorderOrder.type === "DINE_IN") setTableIdRaw("");
    setAddTargetId(null);
    setActiveOrder(null);
    setCartOpen(false);
    const loadedCount = rebuilt.reduce((s, l) => s + l.quantity, 0);
    const orderNumber = reorderOrder.orderNumber;
    queueMicrotask(() => {
      // Consume the one-shot param so a refresh/remount cannot rebuild the
      // same reorder after the cart has been sent or reset.
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete("reorder");
      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      toast.success(
        translate("{count} item(s) loaded from order #{orderNumber}", {
          count: loadedCount,
          orderNumber,
        }),
      );
      if (skipped > 0) {
        toast.warning(
          translate("{count} item(s) are no longer available and were skipped", {
            count: skipped,
          }),
        );
      }
    });
  }

  const addLine = (
    menuItemId: string,
    name: string,
    unitPrice: number,
    modifierIds: string[],
    modifierLabel: string,
    portion?: Portion,
    courseId?: string,
    weightGrams?: number,
    diner?: DinerAssignment,
    weighing?: Weighing,
    comboSelections?: ComboSelection[],
    kitchenNote?: string,
  ) => {
    const key = cartLineKey(menuItemId, modifierIds, portion, courseId, weightGrams, diner?.seatNumber, diner?.allergyNote, weighing?.grossWeightGrams, weighing?.tareWeightGrams, comboSelections, kitchenNote);
    setLines((prev) => {
      // Weighed lines never merge into a quantity: each weighing is its
      // own line (the server only accepts quantity 1 for them).
      if (weightGrams == null) {
        const existing = prev.find((l) => l.key === key);
        if (existing) {
          return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
        }
      }
      // Identical re-weighings get distinct suffixed keys so per-line
      // edits (kitchen note, course, diner) do not hit every twin row.
      let lineKey = key;
      if (weightGrams != null) {
        const taken = new Set(prev.map((l) => l.key));
        let suffix = 2;
        while (taken.has(lineKey)) {
          lineKey = `${key}#${suffix}`;
          suffix += 1;
        }
      }
      return [...prev, { key: lineKey, menuItemId, name, unitPrice, quantity: 1, modifierIds, modifierLabel, comboSelections, portion, courseId, courseName: courseId ? courseNameById.get(courseId) : undefined, weightGrams, seatNumber: diner?.seatNumber, allergyNote: diner?.allergyNote, grossWeightGrams: weighing?.grossWeightGrams, tareWeightGrams: weighing?.tareWeightGrams, kitchenNote }];
    });
    setCartAnnouncement(translate("{name} added to cart", { name }));
  };

  const handleSelect = (item: MenuItem) => {
    const pause = pauseLabels.get(item.id);
    if (pause) {
      toast.warning(`${item.name} · ${pause}`);
      return;
    }
    if (item.modifierGroups.length > 0 || item.halfPrice != null || item.soldByWeight || (item.isCombo && item.comboMaxSelect > 0)) {
      setPickerItem(item);
      return;
    }
    addLine(
      item.id,
      item.name,
      toInclusivePrice(Number(item.price), Number(item.taxRatePercent ?? 0), taxMode),
      [],
      "",
      undefined,
      item.defaultCourseId ?? undefined,
    );
  };

  // Keyboard-wedge barcode scanner: it types the code as a fast burst + Enter. Listen anywhere on the page except
  // inside a text field (the search box handles its own Enter), look the code up across all categories and add it.
  const scanRef = useRef({ buf: { text: "", last: 0 } as ScanBuffer, items: allItems, select: handleSelect, toast });
  useEffect(() => {
    scanRef.current.items = allItems;
    scanRef.current.select = handleSelect;
    scanRef.current.toast = toast;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      // A dialog (modifier picker, guest ordering sheet) uses plain letters
      // for screen-reader navigation and Enter to activate options. A global
      // scanner must not swallow those keys while one is open.
      if (pickerItem || document.querySelector('[role="dialog"]')) return;
      const r = scanRef.current;
      // While a scanner burst is in progress, swallow printable keys (including
      // space). Otherwise each space in a code like "COLA 500" activates the
      // focused menu tile before the scanned item is added.
      const inBurst =
        r.buf.last !== 0 &&
        e.timeStamp - r.buf.last <= SCAN_MAX_GAP_MS &&
        e.key.length === 1;
      const { buf, code } = pushKey(r.buf, e.key, e.timeStamp);
      r.buf = buf;
      if (inBurst) e.preventDefault();
      if (!code) return;
      e.preventDefault();
      const item = findItemByCode(r.items, code);
      if (item) r.select(item);
      else r.toast.error(translate("No menu item with barcode {code}. Add the barcode to the item or its stock ingredient.", { code }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [translate, pickerItem]);

  const handleModifierConfirm = (modifierIds: string[], modifierLabel: string, portion?: Portion, weightGrams?: number, diner?: DinerAssignment, weighing?: Weighing, comboSelections?: ComboSelection[]) => {
    if (!pickerItem || pauseLabels.has(pickerItem.id)) return;
    const modifierTotal = modifierIds.reduce((sum, id) => {
      const mod = pickerItem.modifierGroups
        .flatMap((g) => g.modifierGroup.modifiers)
        .find((m) => m.id === id);
      return sum + (mod ? Number(mod.priceAdjustment) : 0);
    }, 0);
    // Weighed charge mirrors the server formula for display; the server
    // recomputes authoritatively from weightGrams + the menu per-kg price.
    const base =
      weightGrams != null
        ? Math.round(((Number(pickerItem.weightPricePerKg ?? 0) * weightGrams) / 1000) * 100) / 100
        : (portion?.customPrice ??
          (portion?.kind === "HALF" ? Number(pickerItem.halfPrice) : Number(pickerItem.price)));
    addLine(
      pickerItem.id,
      pickerItem.name,
      toInclusivePrice(
        base + modifierTotal,
        Number(pickerItem.taxRatePercent ?? 0),
        taxMode,
      ),
      modifierIds,
      modifierLabel,
      portion,
      pickerItem.defaultCourseId ?? undefined,
      weightGrams,
      diner,
      weighing,
      comboSelections,
    );
  };

  // Per-line diner quick-entry from the cart (any line, including direct
  // tap-to-add items that never went through the picker dialog).
  const updateLineDiner = (
    key: string,
    seatNumber: number | undefined,
    allergyNote: string | undefined,
  ) => {
    setLines((prev) => {
      const edited = prev.find((l) => l.key === key);
      if (!edited) return prev;
      const targetKey = cartLineKey(edited.menuItemId, edited.modifierIds, edited.portion, edited.courseId, edited.weightGrams, seatNumber, allergyNote, edited.grossWeightGrams, edited.tareWeightGrams, edited.comboSelections, edited.kitchenNote);
      // Another line may already carry the edited configuration (same item
      // apart from seat/allergy). Reusing its key would make both rows share
      // increment/remove actions, so resolve the collision first.
      const existing = prev.find((l) => l.key !== key && l.key === targetKey);
      if (!existing) {
        return prev.map((l) =>
          l.key !== key ? l : { ...l, key: targetKey, seatNumber, allergyNote },
        );
      }
      if (edited.weightGrams != null || existing.weightGrams != null) {
        // Weighed lines never merge (quantity stays 1; the weight is the
        // quantity), so keep this line separate under a unique suffixed key.
        const taken = new Set(
          prev.filter((l) => l.key !== key).map((l) => l.key),
        );
        let suffix = 2;
        while (taken.has(`${targetKey}#${suffix}`)) suffix += 1;
        const uniqueKey = `${targetKey}#${suffix}`;
        return prev.map((l) =>
          l.key !== key ? l : { ...l, key: uniqueKey, seatNumber, allergyNote },
        );
      }
      // Identical non-weighed configuration: fold the edited quantity into
      // the existing line and drop the edited row.
      return prev
        .map((l) =>
          l.key === existing.key
            ? { ...l, quantity: l.quantity + edited.quantity }
            : l,
        )
        .filter((l) => l.key !== key);
    });
  };

  // Same collision handling as updateLineDiner: the note is part of the
  // line key, so editing it can land on an identical existing line.
  const updateLineKitchenNote = (key: string, kitchenNote: string | undefined) => {
    setLines((prev) => {
      const edited = prev.find((l) => l.key === key);
      if (!edited) return prev;
      const targetKey = cartLineKey(edited.menuItemId, edited.modifierIds, edited.portion, edited.courseId, edited.weightGrams, edited.seatNumber, edited.allergyNote, edited.grossWeightGrams, edited.tareWeightGrams, edited.comboSelections, kitchenNote);
      const existing = prev.find((l) => l.key !== key && l.key === targetKey);
      if (!existing) {
        return prev.map((l) => (l.key !== key ? l : { ...l, key: targetKey, kitchenNote }));
      }
      if (edited.weightGrams != null || existing.weightGrams != null) {
        const taken = new Set(prev.filter((l) => l.key !== key).map((l) => l.key));
        let suffix = 2;
        while (taken.has(`${targetKey}#${suffix}`)) suffix += 1;
        const uniqueKey = `${targetKey}#${suffix}`;
        return prev.map((l) => (l.key !== key ? l : { ...l, key: uniqueKey, kitchenNote }));
      }
      return prev
        .map((l) => (l.key === existing.key ? { ...l, quantity: l.quantity + edited.quantity } : l))
        .filter((l) => l.key !== key);
    });
  };

  const updateLineCourse = (key: string, courseId: string | undefined) => {
    setLines((prev) => {
      const edited = prev.find((l) => l.key === key);
      if (!edited) return prev;
      const targetKey = cartLineKey(edited.menuItemId, edited.modifierIds, edited.portion, courseId, edited.weightGrams, edited.seatNumber, edited.allergyNote, edited.grossWeightGrams, edited.tareWeightGrams, edited.comboSelections, edited.kitchenNote);
      // Another row may already hold this exact configuration (e.g. two
      // identical weighings moving courses): reusing its key would make
      // both rows share increment/remove/note actions, so uniquify.
      const taken = new Set(prev.filter((l) => l.key !== key).map((l) => l.key));
      let uniqueKey = targetKey;
      let suffix = 2;
      while (taken.has(uniqueKey)) {
        uniqueKey = `${targetKey}#${suffix}`;
        suffix += 1;
      }
      return prev.map((l) =>
        l.key === key
          ? { ...l, key: uniqueKey, courseId, courseName: courseId ? courseNameById.get(courseId) : undefined }
          : l,
      );
    });
  };

  const updateQuantity = (key: string, delta: number) => {
    const line = lines.find((l) => l.key === key);
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
    if (line) {
      const next = line.quantity + delta;
      setCartAnnouncement(
        next <= 0
          ? translate("{name} removed from cart", { name: line.name })
          : translate("{name} quantity {count}", { name: line.name, count: next }),
      );
    }
  };

  const removeLine = (key: string) => {
    const line = lines.find((l) => l.key === key);
    setLines((prev) => prev.filter((l) => l.key !== key));
    if (line) setCartAnnouncement(translate("{name} removed from cart", { name: line.name }));
  };

  const handleOrderError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.code === "ITEM_UNAVAILABLE") {
      if (err.pausedItems.length) {
        queryClient.setQueriesData<MenuItem[]>({ queryKey: ["menu", "items", branchId] },
          (items) => items && withReportedPauses(items, err.pausedItems));
        void menu.refetch();
        toast.warning(t("menu.removePaused"));
        return;
      }
      void menu.refetch();
    }
    toast.error(err instanceof ApiError ? err.message : fallback);
  };

  const handleSubmit = () => {
    if (createOrder.isPending || addOrderItems.isPending) return;
    if (checkingTable || lines.some((line) => pauseLabels.has(line.menuItemId))) return;
    const sentTableId = tableId;
    const items = lines.map((l) => ({
      menuItemId: l.menuItemId,
      quantity: l.quantity,
      modifierIds: l.modifierIds,
      ...(l.seatNumber != null ? { seatNumber: l.seatNumber } : {}),
      ...(l.allergyNote ? { allergyNote: l.allergyNote } : {}),
      ...(l.kitchenNote ? { kitchenNote: l.kitchenNote } : {}),
      ...(l.weightGrams != null ? { weightGrams: l.weightGrams } : {}),
      ...(l.courseId ? { courseId: l.courseId } : {}),
      ...(l.grossWeightGrams != null
        ? { grossWeightGrams: l.grossWeightGrams, tareWeightGrams: l.tareWeightGrams ?? 0 }
        : {}),
      ...(l.comboSelections?.length ? { comboSelections: l.comboSelections } : {}),
      ...(l.kitchenNote ? { kitchenNote: l.kitchenNote } : {}),
      ...(l.portion
        ? {
            portion: l.portion.kind,
            customPrice: l.portion.customPrice,
            ...(l.portion.kind === "CUSTOM" ? { customLabel: l.portion.customLabel } : {}),
          }
        : {}),
    }));

    if (existingOrder) {
      addOrderItems.mutate(
        { orderId: existingOrder.id, dto: { items } },
        {
          onSuccess: (order) => {
            setDrafts((d) => clearDraft(d, sentTableId));
            setActiveCustomer(existingOrder.customer ?? null);
            setActiveOrder(order);
            setJustSent(true);
            setCartOpen(true);
            toast.success(translate("Added to order #{orderNumber} — sent to kitchen", { orderNumber: order.orderNumber }));
          },
          onError: (err) => handleOrderError(err, translate("Could not add items")),
        },
      );
      return;
    }

    createOrder.mutate(
      {
        type: orderType,
        tableId: orderType === "DINE_IN" ? tableId : undefined,
        ...(cartCustomer ? { customerId: cartCustomer.id } : {}),
        ...(!cartCustomer &&
        removedCustomerDigits !== null &&
        phoneDigits(
          orderType === "TAKEAWAY" ? takeaway.phone : orderType === "DINE_IN" ? dineInPhone : delivery.phone,
        ) === removedCustomerDigits
          ? { skipCustomerResolution: true }
          : {}),
        ...(orderType === "TAKEAWAY" && takeaway.customerName.trim()
          ? { guestName: takeaway.customerName.trim() }
          : {}),
        ...(orderType === "DELIVERY" && delivery.customerName.trim()
          ? { guestName: delivery.customerName.trim() }
          : {}),
        ...(orderType === "TAKEAWAY" && takeaway.phone.trim()
          ? { guestPhone: takeaway.phone.trim() }
          : {}),
        ...(orderType === "DINE_IN" && dineInPhone.trim()
          ? { guestPhone: dineInPhone.trim() }
          : {}),
        ...(orderType === "DELIVERY"
          ? {
              delivery: {
                address: delivery.address,
                pincode: delivery.pincode.trim() || undefined,
                phone: delivery.phone,
              },
            }
          : {}),
        ...(orderType !== "DINE_IN" && scheduledFor
          ? { scheduledFor: new Date(scheduledFor).toISOString() }
          : {}),
        items,
      },
      {
        onSuccess: (order) => {
          setDrafts((d) => clearDraft(d, sentTableId));
          const createdCustomerId = order.customerId ?? null;
          setCreatedWithCustomer(!!createdCustomerId);
          if (createdCustomerId && createdCustomerId !== cartCustomer?.id) {
            // Server linked/created a customer the cart lookup had not
            // identified (typed name + new number): fetch it so checkout
            // shows (and locks to) the customer actually on the bill.
            void api
              .get<Customer>(`/customers/${createdCustomerId}?branchId=${branchId}`)
              .then((c) => {
                setActiveCustomer(c);
                setCartCustomer(c);
              })
              .catch(() => {
                // Could not load the linked customer: unlock the picker
                // rather than stranding checkout with no way to attach.
                setCreatedWithCustomer(false);
              });
          } else {
            setActiveCustomer(cartCustomer);
          }
          setActiveOrder(order);
          setJustSent(true);
          setCartOpen(true);
          toast.success(translate("Order #{orderNumber} sent to kitchen", { orderNumber: order.orderNumber }));
        },
        onError: (err) => handleOrderError(err, translate("Could not create order")),
      },
    );
  };

  const viewExistingOrder = () => {
    if (existingOrder) {
      setActiveCustomer(existingOrder.customer ?? null);
      setActiveOrder(existingOrder);
      setJustSent(false);
      setCartOpen(true);
    }
  };

  // "Back to this table": leave the payment view but stay on the same table and
  // the same bill, so staff can add another round now or take payment later.
  // The sent items are already on the bill; unsent drafts of other tables stay.
  const backToTable = () => {
    if (!activeOrder || orderType !== "DINE_IN" || !tableId) return;
    const billId = activeOrder.id;
    setActiveOrder(null);
    setActiveCustomer(null);
    setCreatedWithCustomer(false);
    setJustSent(false);
    setLines([]);
    setCartOpen(false);
    setSelectedBillId(billId);
  };

  // Leave add-items mode and return to the bill's checkout view (from the
  // cart banner's "Back to bill"): unsent additions are discarded.
  const backToBill = () => {
    const bill = addTargetOrder ?? existingOrder;
    if (!bill) return;
    setAddTargetId(null);
    setLines([]);
    setActiveCustomer(bill.customer ?? null);
    setActiveOrder(bill);
    setJustSent(false);
    setCartOpen(true);
  };

  const resetForNewOrder = () => {
    setJustSent(false);
    setActiveOrder(null);
    setAddTargetId(null);
    setCartOpen(false);
    // The sent cart is gone; other tables' unsent drafts stay.
    setLines([]);
    setSelectedBillId(null);
    setTableIdRaw("");
    setActiveCustomer(null);
    setCartCustomer(null);
    setRemovedCustomerDigits(null);
    setCreatedWithCustomer(false);
    setDineInPhone("");
    setDelivery({ customerName: "", address: "", pincode: "", phone: "" });
    setTakeaway({ customerName: "", phone: "" });
    setScheduledFor("");
  };

  const handleTablePick = (table: RestaurantTable) => setTableId(table.id);

  // Clicking the guest's "requested to pay" banner lands on that exact bill, so
  // the cashier can take the money now. The order is fetched by id (not read
  // from the table's open list) because a bill the guest already asked to close
  // may no longer be OPEN.
  const [requestedBillId, setRequestedBillId] = useState<string | null>(null);
  const requestedBill = useOrder(branchId, requestedBillId);
  useEffect(() => {
    if (!requestedBillId) return;
    const order = requestedBill.data;
    if (order) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the fetched bill into the register once, then clears the pending id
      setActiveCustomer(order.customer ?? null);
      setActiveOrder(order);
      setJustSent(false);
      setCartOpen(true);
      setRequestedBillId(null);
      return;
    }
    if (requestedBill.isError) {
      setRequestedBillId(null);
      toast.error(translate("Could not open that bill"));
    }
  }, [requestedBillId, requestedBill.data, requestedBill.isError, toast, translate]);

  const openRequestedBill = () => {
    if (!paymentRequest) return;
    const { tableId: requestedTableId, orderId } = paymentRequest;
    dismissPaymentRequest();
    // Through setTableId so unsent lines for the current table stay in its draft.
    setOrderType("DINE_IN");
    setTableId(requestedTableId);
    setSelectedBillId(orderId);
    setRequestedBillId(orderId);
  };

  // Counter-first: new tickets default to Takeaway so the menu shows at once;
  // the table grid only appears when the cashier picks Dine-in (or arrives
  // via ?tableId=...).
  // Click-to-order: for a fresh dine-in ticket, land on a visual table grid
  // first — the rest of the flow (menu, cart, bill-or-add-more) is
  // unchanged once a table's picked. Takeaway orders and orders already
  // mid-flow (tableId set, or viewing/paying an order) skip straight past
  // it, same as arriving here from the Tables page's own "New order" link
  // (?tableId=... pre-fills this and never shows the picker).
  const tableLabel = (() => {
    const t = tables.find((x) => x.id === tableId);
    return t ? (t.name ?? translate("Table {number}", { number: t.number })) : "";
  })();
  const showTablePicker = orderType === "DINE_IN" && !tableId && !activeOrder;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {cartAnnouncement}
      </div>
      {paymentRequest && (
        <div
          role="alert"
          className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-start gap-3 rounded-xl border-2 border-primary bg-primary px-4 py-3 text-primary-foreground shadow-xl lg:inset-x-auto lg:right-6"
        >
          <button
            type="button"
            onClick={openRequestedBill}
            title={translate("Open bill")}
            className="flex min-w-0 flex-1 items-start gap-3 text-left"
          >
            <BellRing className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold underline-offset-2 hover:underline">
                {translate("{table} requested to pay with {method}.", {
                  table: paymentRequest.tableName,
                  method: translate(
                    paymentRequest.method === "CARD"
                      ? "Card"
                      : paymentRequest.method === "MPESA"
                        ? "M-Pesa"
                        : "Cash",
                  ),
                })}
              </p>
              {paymentRequest.orderNumber && (
                <p className="mt-0.5 text-xs opacity-90">
                  #{paymentRequest.orderNumber} · {translate("Open bill")}
                </p>
              )}
            </div>
          </button>
          <button
            type="button"
            aria-label={translate("Dismiss message")}
            className="shrink-0 opacity-80 hover:opacity-100"
            onClick={dismissPaymentRequest}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
      <StatusNote note={note} onClear={clearNote} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <KitchenProgressWidget branchId={branchId} />
        </div>
        <a
          href="/customer-display"
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          title={translate("Opens the customer-facing screen in a new window — drag it to the second monitor")}
        >
          <MonitorSmartphone className="h-3.5 w-3.5" />
          {translate("Customer display")}
        </a>
      </div>

      <BranchNotice />

      {showTablePicker ? (
        <Card className="flex-1 overflow-hidden p-5">
          <PosTablePicker
            floors={floors ?? []}
            onSelect={handleTablePick}
            isLoading={floorsQuery.isLoading || branchLoading}
            error={floorsQuery.isError ? floorsQuery.error : null}
            onRetry={() => void floorsQuery.refetch()}
            retrying={floorsQuery.isFetching}
          />
        </Card>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-hidden lg:grid-cols-[1fr_360px]">
          <div className="flex min-h-0 flex-col gap-3">
            <Card className="min-h-0 flex-1 overflow-hidden p-3 sm:p-5">
              <ProductGrid
                branchId={branchId}
                onSelect={handleSelect}
                menu={menu}
                pauseLabels={pauseLabels}
                taxMode={taxMode}
              />
            </Card>
          </div>

          <Card
            className={cn(
              "flex min-h-0 flex-col overflow-hidden p-5",
              cartOpen
                ? "max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:rounded-none max-lg:p-4 max-lg:pt-[max(1rem,env(safe-area-inset-top))] max-lg:pb-[max(1rem,env(safe-area-inset-bottom))]"
                : "max-lg:hidden",
            )}
          >
            <button
              type="button"
              onClick={() => setCartOpen(false)}
              className="mb-3 -ml-1 flex items-center gap-1 text-sm font-medium text-muted-foreground lg:hidden"
            >
              <ChevronLeft className="h-4 w-4" />
              {translate("Back to menu")}
            </button>
            {activeOrder && (
              <div
                role="status"
                className="mb-3 flex flex-col gap-2 rounded-xl border border-success/30 bg-success/10 p-3"
              >
                <p className="text-sm font-medium text-foreground">
                  {justSent ? translate("Order #{orderNumber} sent to kitchen", { orderNumber: activeOrder.orderNumber }) : translate("Bill #{orderNumber}", { orderNumber: activeOrder.orderNumber })}
                  {orderType === "DINE_IN" && tableId && (
                    <span className="font-normal text-muted-foreground"> · {tableLabel}</span>
                  )}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {orderType === "DINE_IN" && tableId && (
                    <Button type="button" variant="outline" className="h-11" onClick={backToTable}>
                      {translate("Back to this table")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    className={cn("h-11", !(orderType === "DINE_IN" && tableId) && "sm:col-span-2")}
                    onClick={resetForNewOrder}
                  >
                    {translate("Back to POS menu")}
                  </Button>
                </div>
              </div>
            )}
            <div className="flex min-h-0 flex-1 flex-col">
            {activeOrder ? (
              <CheckoutPanel
                order={activeOrder}
                branchId={branchId}
                initialCustomer={activeCustomer}
                customerLocked={createdWithCustomer || !!existingOrder?.customer}
                onDone={resetForNewOrder}
                onAddItemsInPos={enterAddMode}
              />
            ) : (
              <CartPanel
                lines={lines}
                pauseLabels={pauseLabels}
                orderType={orderType}
                onOrderTypeChange={handleOrderTypeChange}
                tables={tables}
                tableId={tableId}
                onTableChange={setTableId}
                onIncrement={(key) => updateQuantity(key, 1)}
                onDecrement={(key) => updateQuantity(key, -1)}
                onRemove={removeLine}
                onSubmit={handleSubmit}
                isSubmitting={createOrder.isPending || addOrderItems.isPending}
                existingOrderNumber={existingOrder?.orderNumber}
                onViewExistingOrder={existingOrder ? viewExistingOrder : undefined}
                onCancelAdd={existingOrder ? backToBill : undefined}
                existingBill={
                  existingBill
                    ? {
                        customerName:
                          existingBill.customer?.name ?? existingBill.guestName ?? null,
                        customerPhone:
                          existingBill.customer?.phone ?? existingBill.guestPhone ?? null,
                        deliveryAddress: existingBill.deliveryAddress ?? null,
                        deliveryPincode: existingBill.deliveryPincode ?? null,
                        totalAmount: existingBill.totalAmount,
                        items: existingBill.items.map((i) => ({
                          id: i.id,
                          label: `${i.quantity}× ${i.nameSnapshot}`,
                          detail:
                            [
                              ...i.modifiers.map((m) => m.nameSnapshot),
                              ...(i.comboComponents ?? []).map(
                                (c) => `${c.quantity * i.quantity}× ${c.nameSnapshot}`,
                              ),
                            ].join(", ") || undefined,
                          lineTotal: i.lineTotal,
                        })),
                      }
                    : undefined
                }
                onEditExistingBill={existingBill && canEditBill ? () => setEditBillOpen(true) : undefined}
                openBills={existingOrders?.map((o) => ({ id: o.id, orderNumber: o.orderNumber }))}
                selectedBillId={existingOrder?.id ?? null}
                onSelectBill={setSelectedBillId}
                checkingTable={checkingTable}
                delivery={delivery}
                onDeliveryChange={setDelivery}
                dineInPhone={dineInPhone}
                onDineInPhoneChange={setDineInPhone}
                customer={cartCustomer}
                onCustomerChange={handleCartCustomerChange}
                onExplicitCustomerRemove={setRemovedCustomerDigits}
                takeaway={takeaway}
                onTakeawayChange={setTakeaway}
                scheduledFor={scheduledFor}
                onScheduledForChange={setScheduledFor}
                branchId={branchId}
                taxMode={taxMode}
                ticketMode={ticketMode}
                courses={activeCourses}
                onCourseChange={updateLineCourse}
                onDinerChange={updateLineDiner}
                onKitchenNoteChange={updateLineKitchenNote}
              />
            )}
            </div>
          </Card>
        </div>
      )}

      {!showTablePicker && !cartOpen && (lines.length > 0 || activeOrder || existingOrder) && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex h-14 items-center justify-between rounded-2xl bg-primary px-4 text-primary-foreground shadow-lg active:scale-[0.98] lg:hidden"
          style={{ backgroundImage: "var(--gradient-primary)" }}
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <ShoppingCart className="h-5 w-5" />
            {activeOrder
              ? translate("Order #{orderNumber} — pay", { orderNumber: activeOrder.orderNumber })
              : lines.length > 0
                ? translate(lines.reduce((n, l) => n + l.quantity, 0) === 1 ? "View cart · 1 item" : "View cart · {reduce} items", { reduce: lines.reduce((n, l) => n + l.quantity, 0) })
                : translate("Open bill #{orderNumber} — view", { orderNumber: (existingOrder?.orderNumber) ?? "" })}
          </span>
          {!activeOrder && lines.length > 0 && (
            <span className="text-sm font-semibold tabular-nums" aria-live="polite">
              {fmt.currency(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0))}
            </span>
          )}
        </button>
      )}

      <EditBillDialog
        branchId={branchId}
        orderId={existingBill?.id ?? existingOrder?.id ?? ""}
        open={editBillOpen}
        onOpenChange={setEditBillOpen}
        onAddItemsInPos={enterAddMode}
      />
      <ModifierPickerDialog
        item={
          pickerItem
            ? {
                ...pickerItem,
                comboComponents: (pickerComboComponents ?? []).map((c) => ({
                  componentItemId: c.componentItemId,
                  name: c.componentItem.name,
                  unavailable:
                    !c.componentItem.isActive ||
                    (c.componentItem.pausedUntil != null &&
                      new Date(c.componentItem.pausedUntil) > new Date()),
                })),
              }
            : null
        }
        pauseLabel={pickerItem ? pauseLabels.get(pickerItem.id) : undefined}
        open={!!pickerItem}
        onOpenChange={(open) => !open && setPickerItem(null)}
        onConfirm={handleModifierConfirm}
        allowCustom
      />
    </div>
  );
}
