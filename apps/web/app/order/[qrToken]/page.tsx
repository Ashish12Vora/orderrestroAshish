"use client";

import { combineAllergenSummaries, type AllergenSummary as AllergenInfo } from "@nodedr-restaurant/types";
import { AllergenSummary } from "@/components/allergens/allergen-summary";
import { Banknote, BellRing, CheckCircle2, CreditCard, Leaf, Minus, Plus, Receipt, Smartphone, UtensilsCrossed } from "lucide-react";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { PauseBadge } from "@/components/menu/pause-badge";
import { useMenuPauseLabels } from "@/hooks/use-menu-pauses";
import { withReportedMenuPauses } from "@/lib/menu-pauses";
import { RatingCard } from "@/components/order/rating-card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ModifierPickerDialog } from "@/components/pos/modifier-picker-dialog";
import { PopBurst } from "@/components/order/pop-burst";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n/context";
import { LOCALE_TAGS } from "@/lib/i18n/locales";
import { api, ApiError } from "@/lib/api";
import { playSuccessChime, vibrateSuccess } from "@/lib/celebrate";
import { formatCurrency } from "@/lib/format";
import { toInclusivePrice } from "@/lib/pricing-preview";
import { uuid } from "@/lib/uuid";

interface PublicMenuItem {
  allergenInformation?: AllergenInfo;
  id: string;
  name: string;
  description: string | null;
  price: string;
  soldByWeight?: boolean;
  weightPricePerKg?: string | null;
  comboMinSelect?: number;
  comboMaxSelect?: number;
  comboComponents?: { componentItemId: string; componentItem: { name: string } }[];
  taxRatePercent: string;
  pausedUntil: string | null;
  isVeg: boolean;
  modifierGroups: {
    modifierGroup: {
      id: string;
      name: string;
      minSelect: number;
      maxSelect: number;
      isRequired: boolean;
      modifiers: { allergenInformation?: AllergenInfo; id: string; name: string; priceAdjustment: string; isDefault: boolean }[];
    };
  }[];
}

// One cart line = an item plus its chosen options; the same item with
// different options is a separate line.
interface CartLine {
  key: string;
  menuItemId: string;
  modifierIds: string[];
  label: string;
  unitPrice: number;
  quantity: number;
  weightGrams?: number;
  grossWeightGrams?: number;
  tareWeightGrams?: number;
  comboSelections?: { componentItemId: string; quantity: number }[];
}

interface PublicStatus {
  order: {
    id: string;
    orderNumber?: string;
    status: string;
    acceptance?: string;
    paid: boolean;
    payIntent?: "CASH" | "ONLINE" | null;
    heldForPayment?: boolean;
    paymentRequestedAt?: string | null;
    paymentRequestMethod?: "CASH" | "CARD" | "MPESA" | null;
    kitchen: "WAITING_PAYMENT" | "SENT" | "NEW" | "PREPARING" | "READY" | "SERVED";
    lastPayment?: "CREATED" | "SUCCEEDED" | "FAILED" | "EXPIRED" | "NEEDS_REVIEW" | null;
    paged: boolean;
    items?: { id: string; nameSnapshot: string; quantity: number; status: string }[];
  } | null;
  openRequests: ("WAITER" | "BILL")[];
}

// What the request-payment endpoint answers. Cash/card stop at `ok`; M-Pesa
// also returns the gateway payment (no checkoutUrl — it is a push) whose
// status this page then polls until the guest enters their PIN.
interface PaymentRequestResult {
  ok: boolean;
  method: "CASH" | "CARD" | "MPESA";
  payment?: {
    id: string;
    providerRef: string | null;
    type: "hosted" | "push";
    status: string;
    amountMinor: number;
    currency: string;
  };
}

const ITEM_STATUS_LABEL: Record<string, string> = {
  NEW: "order.received",
  ACCEPTED: "order.received",
  PREPARING: "order.preparing",
  READY: "order.ready",
  SERVED: "order.served",
  CANCELLED: "order.cancelled",
};

interface PublicMenuCategory {
  id: string;
  name: string;
  items: PublicMenuItem[];
}

interface PublicMenuResponse {
  branchName: string;
  timezone: string;
  currency: string;
  taxMode: "INCLUSIVE" | "EXCLUSIVE";
  serviceChargePercent?: string;
  serviceChargeFlat?: string;
  tableName: string;
  categories: PublicMenuCategory[];
  payments?: { cash: boolean; online: boolean; mpesa?: boolean };
  session?: { required: boolean };
}

export default function PublicMenuPage({
  params,
}: {
  params: Promise<{ qrToken: string }>;
}) {
  const { qrToken } = use(params);
  const { t, locale } = useI18n();
  const nameStorageKey = `qr-guest-name:${qrToken}`;
  const [cart, setCart] = useState<CartLine[]>([]);
  const [pickerItem, setPickerItem] = useState<PublicMenuItem | null>(null);
  const queryClient = useQueryClient();
  const [placed, setPlaced] = useState<{ orderNumber: string } | null>(null);
  const [guestName, setGuestName] = useState("");
  const [payChoice, setPayChoice] = useState<"CASH" | "ONLINE">("CASH");
  const [payError, setPayError] = useState<string | null>(null);
  // One key per basket + payment choice, kept across retries so a double tap or a dropped connection cannot make a second order.
  const attempt = useRef<{ sig: string; key: string } | null>(null);
  // The table code the staff gave the guest is traded for a grant kept only in this tab. Old or copied QR photos have none.
  const sKey = `table-session:${qrToken}`;
  const [grant, setGrant] = useState<string | null>(null);
  // A verified tag tap (see /t/[ref]) is a short-lived proof of being at THIS table. The first order opens the table and the
  // server then hands back a normal session grant, which replaces it.
  const aKey = `table-access:${qrToken}`;
  const [access, setAccess] = useState<string | null>(null);
  const grantRef = useRef<string | null>(null); // the newest grant, readable in the same tick it arrives (payment starts right after the order)
  const [codeDraft, setCodeDraft] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [sessionMsg, setSessionMsg] = useState<string | null>(null);
  // This phone's stable device id for the seated-table pass binding (kept
  // per browser; the server stores only its hash-equivalent for matching).
  const deviceIdRef = useRef<string | null>(null);
  const deviceId = (): string | null => {
    if (deviceIdRef.current) return deviceIdRef.current;
    try {
      let id = localStorage.getItem("table-device-id");
      if (!id) {
        id = uuid();
        localStorage.setItem("table-device-id", id);
      }
      deviceIdRef.current = id;
      return id;
    } catch {
      return null;
    }
  };
  const hdr = (): RequestInit => {
    const g = grantRef.current ?? grant;
    const headers: Record<string, string> = {};
    if (g) headers["X-Table-Session"] = g;
    if (access) headers["X-Table-Access"] = access;
    const d = typeof window === "undefined" ? null : deviceId();
    if (d) headers["X-Table-Device"] = d;
    return Object.keys(headers).length ? { headers } : {};
  };
  // Seated-table scan join: one tap trades the printed table QR for a
  // device-bound pass (no code, no staff, no screens). The typed code and
  // rotating-QR paths below remain as fallbacks.
  const joinByScanTap = async () => {
    setJoining(true);
    setCodeError(null);
    try {
      const r = await api.post<{ token: string }>(
        `/public/menu/${qrToken}/session/scan`,
        { deviceId: deviceId() },
      );
      try { sessionStorage.setItem(sKey, r.token); } catch { /* storage blocked: in-memory only */ }
      grantRef.current = r.token;
      setGrant(r.token);
      setSessionMsg(null);
    } catch (e) {
      setCodeError(e instanceof ApiError ? e.message : "order.invalidCode");
    }
    setJoining(false);
  };
  const lostSession = (e: unknown) => {
    const code = e instanceof ApiError ? e.code : undefined;
    if (code === "TABLE_SESSION_REQUIRED" || code === "TABLE_SESSION_EXPIRED") {
      try { sessionStorage.removeItem(sKey); sessionStorage.removeItem(aKey); } catch { /* storage blocked */ }
      grantRef.current = null;
      setGrant(null);
      setAccess(null);
      setSessionMsg(e instanceof ApiError ? e.message : "order.sessionEnded");
      return true;
    }
    return false;
  };
  const joinTable = async () => {
    setJoining(true);
    setCodeError(null);
    try {
      const r = await api.post<{ token: string }>(`/public/menu/${qrToken}/session`, { code: codeDraft });
      try { sessionStorage.setItem(sKey, r.token); } catch { /* storage blocked: the grant lives in memory only */ }
      grantRef.current = r.token;
      setGrant(r.token);
      setSessionMsg(null);
      setCodeDraft("");
    } catch (e) {
      setCodeError(e instanceof ApiError ? e.message : "order.invalidCode");
    }
    setJoining(false);
  };
  // A phone that scanned the rotating QR on the table screen arrives with ?j=<short-lived token>: trade it for this
  // phone's own grant, then take the token out of the address bar so it is not bookmarked or shared.
  const joinToken = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("j");
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!joinToken) return;
    let alive = true;
    (async () => {
      try {
        const r = await api.post<{ token: string }>(`/public/menu/${qrToken}/session`, { joinToken });
        if (!alive) return;
        try { sessionStorage.setItem(sKey, r.token); } catch { /* storage blocked */ }
        grantRef.current = r.token;
        setGrant(r.token);
        setSessionMsg(null);
      } catch (e) {
        if (alive) setScanMsg(e instanceof ApiError ? e.message : "order.joinFailed");
      }
      try { window.history.replaceState(null, "", window.location.pathname); } catch { /* ignore */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [nameDraft, setNameDraft] = useState("");

  // Read any name saved earlier this session after mount, not in the state
  // initializer — sessionStorage isn't available during server rendering,
  // so reading it there would make the client's first render disagree with
  // the server-rendered HTML. This is the legitimate exception the
  // set-state-in-effect rule carves out for genuine external-system reads
  // (a browser storage API unavailable until after hydration), not the
  // derive-state-from-already-available-data anti-pattern it otherwise
  // flags.
  useEffect(() => {
    try {
      const g = sessionStorage.getItem(sKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (g) { grantRef.current = g; setGrant(g); }
      const a = sessionStorage.getItem(aKey);
      if (a) setAccess(a);
    } catch { /* storage blocked */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(nameStorageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setGuestName(saved);
    } catch {
      // Storage can be blocked (private mode / embedded webview); the menu
      // still works with in-memory state only.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (placed) {
      vibrateSuccess();
      playSuccessChime();
    }
  }, [placed]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["public-menu", qrToken],
    queryFn: () => api.get<PublicMenuResponse>(`/public/menu/${qrToken}`),
    retry: false,
    refetchInterval: (query) => query.state.data && !placed ? 15_000 : false,
  });
  const menuItems = useMemo(() => data?.categories.flatMap((category) => category.items), [data]);
  const pauseLabels = useMenuPauseLabels(menuItems, data?.timezone);
  const hasPaused = cart.some((line) => pauseLabels.has(line.menuItemId));
  const formatPrice = (amount: number | string) => formatCurrency(amount, data?.currency, LOCALE_TAGS[locale]);
  const displayPrice = (item: PublicMenuItem, extra = 0) =>
    toInclusivePrice(
      Number(item.price) + extra,
      Number(item.taxRatePercent ?? 0),
      data?.taxMode ?? "INCLUSIVE",
    );

  // Live status of the table's tab and any pending waiter/bill request.
  const { data: status } = useQuery({
    queryKey: ["public-status", qrToken, grant],
    queryFn: () => api.get<PublicStatus>(`/public/menu/${qrToken}/status`,
      grant ? hdr() : undefined),
    refetchInterval: 8000,
    enabled: !!data,
  });

  const requestService = useMutation({
    mutationFn: (type: "WAITER" | "BILL") => api.post(`/public/menu/${qrToken}/request`, { type }, hdr()),
    onError: (e) => { lostSession(e); },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["public-status", qrToken] }),
  });

  // "Request bill": cash or card notify the waiter; M-Pesa actually charges
  // the bill through the restaurant's gateway (an STK push to the guest's
  // phone, with no page to visit).
  const [billOpen, setBillOpen] = useState(false);
  // The M-Pesa steps inside that same dialog: choose the method -> type the
  // phone -> wait for the PIN. The order is only paid once Daraja confirms it.
  const [mpesaEntry, setMpesaEntry] = useState(false);
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [mpesaWait, setMpesaWait] = useState<{ paymentId: string; phone: string } | null>(null);
  const requestPayment = useMutation({
    mutationFn: (input: { method: "CASH" | "CARD" | "MPESA"; phone?: string }) => {
      const orderId = status?.order?.id;
      if (!orderId) throw new Error("no order");
      return api.post<PaymentRequestResult>(
        `/public/menu/${qrToken}/orders/${orderId}/request-payment`,
        { ...input, origin: typeof window === "undefined" ? undefined : window.location.origin },
        hdr(),
      );
    },
    onError: (e) => { lostSession(e); },
    onSuccess: (result, input) => {
      if (input.method === "MPESA" && result.payment) {
        // Keep the dialog on the "enter your PIN" step: nothing is paid yet.
        setMpesaWait({ paymentId: result.payment.id, phone: mpesaPhone.trim() });
      } else {
        setBillOpen(false);
      }
      void queryClient.invalidateQueries({ queryKey: ["public-status", qrToken] });
    },
  });
  // A push payment has no page to return to, so ask its status until it is
  // paid, cancelled or timed out. The server checks Daraja (and settles the
  // bill) before answering, which is also how this page learns it was paid.
  const mpesaPoll = useQuery({
    queryKey: ["mpesa-payment", mpesaWait?.paymentId],
    queryFn: () => api.get<{ status: string; test?: boolean }>(`/payment-gateways/return-status/${mpesaWait!.paymentId}`),
    enabled: !!mpesaWait,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s && s !== "CREATED" ? false : 4000;
    },
  });
  const mpesaStatus = mpesaWait ? mpesaPoll.data?.status ?? "CREATED" : null;
  useEffect(() => {
    if (mpesaStatus === "SUCCEEDED") {
      void queryClient.invalidateQueries({ queryKey: ["public-status", qrToken] });
    }
  }, [mpesaStatus, queryClient, qrToken]);
  // Every way out of the bill dialog lands here, so a paid, failed or still-
  // waiting M-Pesa step never lingers into the next time it is opened.
  const closeBill = () => {
    setBillOpen(false);
    setMpesaEntry(false);
    setMpesaWait(null);
    setMpesaPhone("");
    requestPayment.reset();
  };

  // Only offer what the restaurant actually runs: M-Pesa needs it to be the
  // active gateway, otherwise the server would refuse the push.
  const billMethods = [
    { method: "CASH" as const, label: "order.payCash", Icon: Banknote },
    { method: "CARD" as const, label: "order.payCard", Icon: CreditCard },
    ...(data?.payments?.mpesa
      ? [{ method: "MPESA" as const, label: "order.payMpesa", Icon: Smartphone }]
      : []),
  ];

  const startOnlinePayment = async (orderId: string) => {
    setPayError(null);
    try {
      const pay = await api.post<{ checkoutUrl: string | null }>(`/public/menu/${qrToken}/orders/${orderId}/pay-online`, { origin: window.location.origin }, hdr());
      if (!pay.checkoutUrl) throw new Error("no link");
      window.location.href = pay.checkoutUrl;
    } catch (e) {
      setPayError(e instanceof ApiError ? e.message : "order.paymentPageFailed");
      void queryClient.invalidateQueries({ queryKey: ["public-status", qrToken] });
    }
  };

  const payAtRegister = useMutation({
    mutationFn: (orderId: string) => api.post(`/public/menu/${qrToken}/orders/${orderId}/pay-cash`, undefined, hdr()),
    onSuccess: () => { setPayError(null); void queryClient.invalidateQueries({ queryKey: ["public-status", qrToken] }); },
    onError: (e) => setPayError(e instanceof ApiError ? e.message : "order.changeFailed"),
  });

  const items = cart.map((l) => ({
    menuItemId: l.menuItemId,
    quantity: l.quantity,
    modifierIds: l.modifierIds,
    ...(l.weightGrams
      ? {
          weightGrams: l.weightGrams,
          ...(l.grossWeightGrams != null
            ? { grossWeightGrams: l.grossWeightGrams, tareWeightGrams: l.tareWeightGrams ?? 0 }
            : {}),
        }
      : {}),
    ...(l.comboSelections?.length ? { comboSelections: l.comboSelections } : {}),
  }));
  const orderRequest = { items, payment: payChoice, guestName };
  const placeOrder = useMutation({
    mutationFn: (body: typeof orderRequest) => {
      const sig = JSON.stringify(body);
      if (!attempt.current || attempt.current.sig !== sig) attempt.current = { sig, key: uuid() };
      return api.post<{ id: string; orderNumber: string; ratingToken?: string; sessionGrant?: string }>(`/public/menu/${qrToken}/order`, { ...body, idempotencyKey: attempt.current.key }, hdr());
    },
    onError: (e) => {
      lostSession(e);
      if (e instanceof ApiError && e.code === "ITEM_UNAVAILABLE") {
        queryClient.setQueryData<PublicMenuResponse>(["public-menu", qrToken], (current) => withReportedMenuPauses(current, e.pausedItems));
        void queryClient.invalidateQueries({ queryKey: ["public-menu", qrToken] });
      }
    },
    onSuccess: async (order, request) => {
      attempt.current = null;
      if (order.sessionGrant) {
        // The order opened (or joined) the table: from now on this phone holds an ordinary session grant.
        try { sessionStorage.setItem(sKey, order.sessionGrant); sessionStorage.removeItem(aKey); } catch { /* storage blocked */ }
        grantRef.current = order.sessionGrant;
        setGrant(order.sessionGrant);
        setAccess(null);
      }
      try { if ((order as { ratingToken?: string }).ratingToken) localStorage.setItem(`rating-token:${order.id}`, (order as { ratingToken?: string }).ratingToken!); } catch { /* storage blocked */ }
      setPlaced(order);
      setCart([]);
      queryClient.invalidateQueries({ queryKey: ["public-status", qrToken] });
      if (request.payment === "ONLINE") await startOnlinePayment(order.id);
    },
  });
  // The previous attempt may already be on the table's tab. Retrying the same
  // basket and payment choice recovers its receipt with the same idempotency key.
  const retryUnknownOrder = placeOrder.isError && JSON.stringify(placeOrder.variables) === JSON.stringify(orderRequest) &&
    (!(placeOrder.error instanceof ApiError) || placeOrder.error.status >= 500);
  const blockedByPause = hasPaused && !retryUnknownOrder;

  const confirmName = () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    try {
      sessionStorage.setItem(nameStorageKey, trimmed);
    } catch {
      // Keep the name for this visit even when persistence is unavailable.
    }
    setGuestName(trimmed);
  };

  const cartCount = cart.reduce((sum, l) => sum + l.quantity, 0);
  const cartTotal = cart.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  // Mirror the server's service-charge quote (percent of the discounted
  // subtotal + flat; no discounts exist on this page) so the amount the
  // guest confirms is the amount the saved bill carries.
  const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
  const serviceCharge =
    cartTotal > 0
      ? round2((cartTotal * Number(data?.serviceChargePercent ?? 0)) / 100) +
        round2(Number(data?.serviceChargeFlat ?? 0))
      : 0;
  const quantityOfItem = (itemId: string) =>
    cart.filter((l) => l.menuItemId === itemId).reduce((sum, l) => sum + l.quantity, 0);

  const addLine = (
    item: PublicMenuItem,
    modifierIds: string[],
    label: string,
    extra: number,
    weightGrams?: number,
    weighing?: { grossWeightGrams: number; tareWeightGrams: number },
    comboSelections?: { componentItemId: string; quantity: number }[],
  ) => {
    if (pauseLabels.has(item.id)) return;
    const comboKey = comboSelections?.length
      ? `:${[...comboSelections]
          .sort((a, b) => a.componentItemId.localeCompare(b.componentItemId))
          .map((s) => `${s.componentItemId}x${s.quantity}`)
          .join(",")}`
      : "";
    const key = `${item.id}:${[...modifierIds].sort().join(",")}${comboKey}:${weightGrams ?? ""}:${weighing?.grossWeightGrams ?? ""}:${weighing?.tareWeightGrams ?? ""}`;
    // Weighed lines are quantity-1 by construction: each weighing is its
    // own line (the shared picker collects grams whenever the item is
    // sold by weight; the server prices per kg authoritatively).
    const unitPrice = weightGrams
      ? toInclusivePrice(
          Math.round((Number(item.weightPricePerKg ?? 0) * weightGrams) / 1000 * 100) / 100 + extra,
          Number(item.taxRatePercent ?? 0),
          data?.taxMode ?? "INCLUSIVE",
        )
      : displayPrice(item, extra);
    const lineLabel = weightGrams
      ? [label, `${weightGrams} g`].filter(Boolean).join(" · ")
      : label;
    setCart((prev) => {
      if (!weightGrams) {
        const existing = prev.find((l) => l.key === key);
        if (existing) return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          key,
          menuItemId: item.id,
          modifierIds,
          label: lineLabel,
          unitPrice,
          quantity: 1,
          weightGrams,
          grossWeightGrams: weighing?.grossWeightGrams,
          tareWeightGrams: weighing?.tareWeightGrams,
          comboSelections,
        },
      ];
    });
  };
  const handleAdd = (item: PublicMenuItem) => {
    if (item.soldByWeight || (item.comboMaxSelect ?? 0) > 0 || item.modifierGroups.length > 0) setPickerItem(item);
    else addLine(item, [], "", 0);
  };
  const removeOne = (itemId: string) =>
    setCart((prev) => {
      const idx = [...prev].reverse().findIndex((l) => l.menuItemId === itemId);
      if (idx < 0) return prev;
      const at = prev.length - 1 - idx;
      return prev
        .map((l, i) => (i === at ? { ...l, quantity: l.quantity - 1 } : l))
        .filter((l) => l.quantity > 0);
    });

  if (error && (!data || (error instanceof ApiError && error.status === 404))) {
    return (
      <div lang={LOCALE_TAGS[locale]} className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background px-6 text-center">
        <UtensilsCrossed className="h-10 w-10 text-muted-foreground" />
        <p className="text-lg font-medium text-foreground">{t("order.qrNotRecognized")}</p>
        <p className="text-sm text-muted-foreground">
          {error instanceof ApiError && error.status !== 404 ? t(error.message) : t("order.askStaffForHelp")}
        </p>
      </div>
    );
  }

  if (placed) {
    return (
      <div lang={LOCALE_TAGS[locale]} className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {t("order.orderPlacedAnnouncement", { number: placed.orderNumber })}
        </div>
        <div className="relative flex h-10 w-10 items-center justify-center">
          <PopBurst />
          <CheckCircle2 className="h-10 w-10 text-success" />
        </div>
        <p className="text-lg font-medium text-foreground">
          {t("order.thankYouName", { name: guestName })}
        </p>
        <p className="text-sm text-muted-foreground">
          {t("order.thanksMessage", { branch: data?.branchName ?? t("order.theKitchen") })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("order.orderNumberSent", { number: placed.orderNumber })}
        </p>
        <Button variant="outline" className="mt-2" onClick={() => setPlaced(null)}>
          {t("order.orderMore")}
        </Button>
      </div>
    );
  }

  if (!guestName) {
    return (
      <div lang={LOCALE_TAGS[locale]} className="relative flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center">
        <div className="absolute right-4 top-4">
          <LanguageSwitcher compact />
        </div>
        <UtensilsCrossed className="h-8 w-8 text-primary" />
        {isLoading ? (
          <Skeleton className="h-7 w-40" />
        ) : (
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {data?.branchName}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{data?.tableName}</p>
          </div>
        )}
        <form
          className="flex w-full max-w-xs flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            confirmName();
          }}
        >
          <div className="flex flex-col gap-2 text-left">
            <Label htmlFor="guest-name">{t("order.whatsYourName")}</Label>
            <Input
              id="guest-name"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder={t("order.namePlaceholder")}
              autoFocus
              maxLength={60}
            />
          </div>
          <Button type="submit" className="h-11" disabled={!nameDraft.trim()}>
            {t("order.continueToMenu")}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div lang={LOCALE_TAGS[locale]} className="relative min-h-screen bg-background pb-24">
      <header className="border-b border-border px-5 py-6 text-center">
        <div className="absolute right-4 top-4">
          <LanguageSwitcher compact />
        </div>
        {isLoading ? (
          <Skeleton className="mx-auto h-7 w-40" />
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {data?.branchName}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{data?.tableName}</p>
          </>
        )}
      </header>

      <main className="mx-auto max-w-lg px-5 py-6">
        {isLoading ? (
          <div className="flex flex-col gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20 rounded-2xl" />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {data?.categories.map((category) => (
              <section key={category.id} className="flex flex-col gap-3">
                <h2 className="text-[13px] font-medium uppercase tracking-wide text-muted-foreground">
                  {category.name}
                </h2>
                <div className="flex flex-col divide-y divide-border">
                  {category.items.map((item) => {
                    const quantity = quantityOfItem(item.id);
                    return (
                      <div key={item.id} className="flex items-start justify-between gap-4 py-3">
                        <div className="flex items-start gap-2">
                          <Leaf
                            className={`mt-1 h-3.5 w-3.5 shrink-0 ${item.isVeg ? "text-success" : "text-destructive"}`}
                          />
                          <div>
                            <p className="text-sm font-medium text-foreground">{item.name}</p>
                            <PauseBadge label={pauseLabels.get(item.id)} />
                            <AllergenSummary information={item.allergenInformation} compact />
                            {item.description && (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {item.description}
                              </p>
                            )}
                            <span className="mt-1 block text-sm font-medium tabular-nums text-foreground">
                              {item.soldByWeight
                                ? `${formatPrice(toInclusivePrice(Number(item.weightPricePerKg ?? 0), Number(item.taxRatePercent ?? 0), data?.taxMode ?? "INCLUSIVE"))} / kg`
                                : formatPrice(displayPrice(item))}
                            </span>
                          </div>
                        </div>
                        {quantity > 0 ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={t("order.decrease", { name: item.name })}
                              onClick={() => removeOne(item.id)}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <span className="w-5 text-center text-sm tabular-nums">{quantity}</span>
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={t("order.increase", { name: item.name })}
                              onClick={() => handleAdd(item)}
                              disabled={pauseLabels.has(item.id)}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                            aria-label={`${t("order.add")} ${item.name}`}
                            onClick={() => handleAdd(item)}
                            disabled={pauseLabels.has(item.id)}
                          >
                            {t("order.add")}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {data?.session?.required && !grant && access && (
        <p className="mx-auto max-w-lg px-5 pt-4 text-sm text-muted-foreground" data-testid="tap-verified">{t("order.verified")}</p>
      )}

      {data?.session?.required && !grant && !access && (
        <section aria-label={t("order.code")} className="mx-auto max-w-lg px-5 pt-4">
          <div className="rounded-2xl border border-primary/40 bg-primary/5 p-4">
            <h2 className="text-base font-semibold text-foreground">{t("order.scanTitle")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("order.scanHint")}</p>
            {scanMsg && <p role="alert" className="mt-2 text-sm text-destructive">{t(scanMsg)}</p>}
            {sessionMsg && <p role="alert" className="mt-2 text-sm text-destructive">{t(sessionMsg)}</p>}
            <Button
              type="button"
              className="mt-3 h-12 w-full text-base"
              disabled={joining}
              onClick={() => void joinByScanTap()}
            >
              {joining ? t("order.checking") : t("order.startOrdering")}
            </Button>
            <p className="mt-2 text-center text-xs text-muted-foreground">{t("order.orCode")}</p>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (codeDraft.trim().length >= 6) void joinTable(); }}>
              <label className="sr-only" htmlFor="table-code">{t("order.code")}</label>
              <input id="table-code" value={codeDraft} onChange={(e) => setCodeDraft(e.target.value.toUpperCase())} maxLength={8} autoCapitalize="characters" autoComplete="off" spellCheck={false} inputMode="text" className="h-12 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-center text-xl font-semibold uppercase tracking-[0.3em]" placeholder="ABC234" />
              <Button type="submit" className="h-12" disabled={joining || codeDraft.trim().length < 6}>{joining ? t("order.checking") : t("order.join")}</Button>
            </form>
            {codeError && <p role="alert" className="mt-2 text-sm text-destructive">{t(codeError)}</p>}
          </div>
        </section>
      )}

      {status && (status.order || status.openRequests.length > 0 || data) && (
        <section className="mx-auto max-w-lg px-5 pb-6">
          {status.order && (
            <div className="mb-4 rounded-2xl border border-border p-4">
              {status.order.orderNumber && <p className="text-sm font-medium text-foreground">
                {t("order.orderNumber", { number: status.order.orderNumber })}
                {status.order.acceptance === "PENDING" && ` — ${t("order.awaitingConfirmation")}`}
              </p>}
              {status.order.paged && (
                <p role="alert" className="mt-2 rounded-xl bg-success/15 px-3 py-2 text-sm font-semibold text-foreground">{t("order.collect")}</p>
              )}
              <p className="mt-2 text-sm text-foreground" data-testid="order-state">
                {status.order.paid
                  ? `${t("order.paid")} `
                  : status.order.payIntent === "CASH"
                    ? `${t("order.cashDue")} `
                    : status.order.heldForPayment
                      ? `${t("order.waitingPayment")} `
                      : ""}
                {t(`order.kitchen.${status.order.kitchen}`)}
              </p>
              {status.order.paid && <div className="mt-3"><RatingCard orderId={status.order.id} /></div>}
              {!status.order.paid && status.order.payIntent === "ONLINE" && (
                <div className="mt-3 flex flex-col gap-2">
                  {(status.order.lastPayment === "FAILED" || status.order.lastPayment === "EXPIRED") && (
                    <p role="alert" className="text-sm text-destructive">{t("order.chargeFailed")}</p>
                  )}
                  {status.order.lastPayment === "NEEDS_REVIEW" && (
                    <p role="alert" className="text-sm text-destructive">{t("order.chargeUnmatched")}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void startOnlinePayment(status.order!.id)}>{status.order.lastPayment === "FAILED" || status.order.lastPayment === "EXPIRED" ? t("order.retryPayment") : t("order.payNow")}</Button>
                    <Button size="sm" variant="outline" disabled={payAtRegister.isPending} onClick={() => payAtRegister.mutate(status.order!.id)}>{t("order.payCounterInstead")}</Button>
                  </div>
                  {payError && <p role="alert" className="text-sm text-destructive">{t(payError)}</p>}
                </div>
              )}
              {status.order.items && <ul className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">
                {status.order.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-3">
                    <span>
                      {i.quantity} × {i.nameSnapshot}
                    </span>
                    <span>{Object.hasOwn(ITEM_STATUS_LABEL, i.status) ? t(ITEM_STATUS_LABEL[i.status]) : i.status}</span>
                  </li>
                ))}
              </ul>}
            </div>
          )}
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="h-11 flex-1"
              disabled={requestService.isPending || status.openRequests.includes("WAITER")}
              onClick={() => requestService.mutate("WAITER")}
            >
              <BellRing className="mr-2 h-4 w-4" />
              {status.openRequests.includes("WAITER") ? t("order.waiterComing") : t("order.callWaiter")}
            </Button>
            {status.order && !status.order.paid && (
              <Button
                variant="outline"
                className="h-11 flex-1"
                disabled={!!status.order.paymentRequestedAt && status.order.paymentRequestMethod !== "MPESA"}
                onClick={() => setBillOpen(true)}
              >
                <Receipt className="mr-2 h-4 w-4" />
                {status.order.paymentRequestedAt && status.order.paymentRequestMethod !== "MPESA" ? t("order.billRequested") : t("order.requestBill")}
              </Button>
            )}
          </div>
          {status.order?.paymentRequestedAt && !status.order.paid && status.order.paymentRequestMethod && status.order.paymentRequestMethod !== "MPESA" && (
            <p role="status" className="mt-3 rounded-xl bg-success/15 px-3 py-2 text-sm font-semibold text-foreground">
              {t("order.paymentRequested")}
              <span className="font-normal text-muted-foreground">
                {" · "}
                {t(status.order.paymentRequestMethod === "CARD" ? "order.payCard" : "order.payCash")}
              </span>
            </p>
          )}
        </section>
      )}

      <Dialog
        open={billOpen}
        onOpenChange={(open) => {
          if (open) setBillOpen(true);
          else closeBill();
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{mpesaEntry || mpesaWait ? t("order.payMpesa") : t("order.requestBillTitle")}</DialogTitle>
            <DialogDescription>
              {mpesaEntry || mpesaWait ? t("order.mpesaPhoneHint") : t("order.requestBillHint")}
            </DialogDescription>
          </DialogHeader>

          {mpesaWait ? (
            mpesaStatus === "SUCCEEDED" ? (
              <div className="flex flex-col items-center gap-2 text-center">
                <CheckCircle2 className="h-9 w-9 text-success" />
                <p role="status" className="text-base font-semibold text-foreground">{t("order.paymentReceived")}</p>
                {mpesaPoll.data?.test && (
                  <p className="text-xs text-warning">{t("order.testPaymentNoCharge")}</p>
                )}
                <Button className="mt-1 h-11 w-full" onClick={closeBill}>{t("order.done")}</Button>
              </div>
            ) : mpesaStatus === "EXPIRED" || mpesaStatus === "FAILED" ? (
              <div className="flex flex-col items-center gap-2 text-center">
                <p role="alert" className="text-sm text-destructive">{t("order.mpesaNotCompleted")}</p>
                <Button
                  className="mt-1 h-11 w-full"
                  onClick={() => {
                    requestPayment.reset();
                    setMpesaWait(null);
                  }}
                >
                  {t("order.tryAgain")}
                </Button>
              </div>
            ) : mpesaStatus === "NEEDS_REVIEW" ? (
              <div className="flex flex-col items-center gap-2 text-center">
                <p role="alert" className="text-sm text-destructive">{t("order.chargeUnmatched")}</p>
                <Button variant="outline" className="mt-1 h-11 w-full" onClick={closeBill}>{t("order.close")}</Button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 text-center">
                <Smartphone className="h-8 w-8 text-primary" aria-hidden />
                <p role="status" aria-live="polite" className="text-sm font-medium text-foreground">
                  {t("order.mpesaWaiting", { phone: mpesaWait.phone })}
                </p>
                <Button variant="outline" size="sm" className="mt-1" onClick={closeBill}>
                  {t("order.close")}
                </Button>
              </div>
            )
          ) : mpesaEntry ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                requestPayment.mutate({ method: "MPESA", phone: mpesaPhone });
              }}
            >
              <div className="flex flex-col gap-1.5 text-left">
                <Label htmlFor="mpesa-phone">{t("order.mpesaPhone")}</Label>
                <Input
                  id="mpesa-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="254712345678"
                  maxLength={15}
                  value={mpesaPhone}
                  onChange={(e) => setMpesaPhone(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                className="h-11"
                disabled={requestPayment.isPending || mpesaPhone.replace(/\D/g, "").length < 9}
              >
                {requestPayment.isPending ? t("order.sendingRequest") : t("order.sendMpesaRequest")}
              </Button>
              <Button type="button" variant="ghost" className="h-9" onClick={() => setMpesaEntry(false)}>
                {t("order.back")}
              </Button>
            </form>
          ) : (
            <div className={`grid gap-2 ${billMethods.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
              {billMethods.map(({ method, label, Icon }) => (
                <button
                  key={method}
                  type="button"
                  disabled={requestPayment.isPending}
                  onClick={() => (method === "MPESA" ? setMpesaEntry(true) : requestPayment.mutate({ method }))}
                  className="flex h-24 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-border text-sm font-semibold text-foreground transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-50"
                >
                  <Icon className="h-6 w-6" aria-hidden />
                  {t(label)}
                </button>
              ))}
            </div>
          )}

          {requestPayment.isPending && !mpesaEntry && !mpesaWait && (
            <p role="status" className="text-center text-sm text-muted-foreground">{t("order.sendingRequest")}</p>
          )}
          {requestPayment.isError && !mpesaWait && (
            <p role="alert" className="text-center text-sm text-destructive">
              {requestPayment.error instanceof ApiError ? t(requestPayment.error.message) : t("order.paymentRequestFailed")}
            </p>
          )}
        </DialogContent>
      </Dialog>

      <ModifierPickerDialog
        item={(() => {
          const found = data?.categories.flatMap(c => c.items).find(i => i.id === pickerItem?.id);
          return found
            ? {
                ...found,
                comboComponents: (found.comboComponents ?? []).map((c) => ({
                  componentItemId: c.componentItemId,
                  name: c.componentItem.name,
                })),
              }
            : null;
        })()}
        pauseLabel={pickerItem ? pauseLabels.get(pickerItem.id) : undefined}
        formatPrice={formatPrice}
        open={!!pickerItem}
        onOpenChange={(open) => !open && setPickerItem(null)}
        onConfirm={(ids, label, _portion, weightGrams, _diner, weighing, comboSelections) => {
          if (!pickerItem) return;
          const extra = ids.reduce((sum, id) => {
            const m = pickerItem.modifierGroups.flatMap((g) => g.modifierGroup.modifiers).find((x) => x.id === id);
            return sum + (m ? Number(m.priceAdjustment) : 0);
          }, 0);
          addLine(pickerItem, ids, label, extra, weightGrams, weighing, comboSelections);
        }}
      />

      <footer className="border-t border-border px-5 py-6 text-center text-xs text-muted-foreground">
        {data?.taxMode === "EXCLUSIVE"
          ? t("order.taxAddedAtBill")
          : t("order.pricesIncludeTax")}
      </footer>

      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-border bg-background px-5 py-4 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
          {data?.payments?.online && (
            <fieldset className="mx-auto mb-3 flex max-w-lg gap-2" aria-label={t("order.howPay")}>
              {([["CASH", "order.payCounter"], ["ONLINE", "order.payPhone"]] as const).map(([v, label]) => (
                <label key={v} className={`flex-1 cursor-pointer rounded-xl border px-3 py-2 text-center text-sm ${payChoice === v ? "border-primary bg-primary/10 font-medium" : "border-border"}`}>
                  <input type="radio" name="pay" className="sr-only" checked={payChoice === v} onChange={() => setPayChoice(v)} />
                  {t(label)}
                </label>
              ))}
            </fieldset>
          )}
          {!data?.payments?.online && <p className="mx-auto mb-2 max-w-lg text-center text-xs text-muted-foreground">{t("order.willPayCounter")}</p>}
          <div className="mx-auto mb-3 max-w-lg"><AllergenSummary compact information={combineAllergenSummaries(cart.flatMap(line => {
            const item = data?.categories.flatMap(c => c.items).find(i => i.id === line.menuItemId);
            return [item?.allergenInformation, ...line.modifierIds.map(id => item?.modifierGroups.flatMap(g => g.modifierGroup.modifiers).find(m => m.id === id)?.allergenInformation)];
          }))} /></div>
          {blockedByPause && <p role="status" className="mx-auto mb-2 max-w-lg text-center text-sm text-warning">{t("menu.removePaused")}</p>}
          {serviceCharge > 0 && (
            <div className="mx-auto mb-2 flex max-w-lg items-center justify-between text-sm text-muted-foreground">
              <span>{t("order.serviceCharge")}</span>
              <span className="tabular-nums">{formatPrice(serviceCharge)}</span>
            </div>
          )}
          <div className="mx-auto flex max-w-lg items-center gap-3">
            <Button
              className="h-12 flex-1"
              disabled={blockedByPause || placeOrder.isPending || (!!data?.session?.required && !grant && !access)}
              onClick={() => placeOrder.mutate(orderRequest)}
            >
              {placeOrder.isPending
                ? t("order.placingOrder")
                : `${t("order.placeOrder")} — ${cartCount} ${cartCount > 1 ? t("order.items") : t("order.item")} · ${formatPrice(cartTotal + serviceCharge)}`}
            </Button>
          </div>
          {placeOrder.isError && !(placeOrder.error instanceof ApiError && placeOrder.error.pausedItems.length && blockedByPause) && (
            <p role="alert" className="mx-auto mt-2 max-w-lg text-center text-xs text-destructive">
              {placeOrder.error instanceof ApiError
                ? t(placeOrder.error.message)
                : t("order.couldNotPlace")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
