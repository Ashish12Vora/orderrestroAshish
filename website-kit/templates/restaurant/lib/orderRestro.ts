/**
 * Browser-side helpers. They call THIS site's own /api/* routes (see app/api),
 * which talk to OrderRestro with the server-held key. Nothing secret lives here.
 */
export type LiveMenuItem = {
  id: string;
  name: string;
  description?: string | null;
  price: number | null;
  isVeg: boolean;
  isVegan?: boolean;
  spiceLevel?: string | null;
  allergens?: string[] | null;
  allergenInformation?: {
    enabled: boolean;
    complete: boolean;
    results: { code: string; name: string; state: string }[];
  } | null;
  availableFrom?: string | null;
  availableTo?: string | null;
  imageUrl: string | null;
  comboMinSelect?: number | null;
  comboMaxSelect?: number | null;
  comboComponents?: { componentItemId: string; componentItem: { name: string; isVeg: boolean } }[] | null;
  modifierGroups?: {
    id: string;
    name: string;
    minSelect: number;
    maxSelect: number;
    isRequired: boolean;
    modifiers: { id: string; name: string; priceAdjustment: unknown; isDefault: boolean }[];
  }[] | null;
};
export type LiveMenuCategory = { id: string; name: string; items: LiveMenuItem[] };

const MENU_CACHE_KEY = "site:live-menu:v1";

function readCachedMenu(): LiveMenuCategory[] | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(MENU_CACHE_KEY) ?? "null") as LiveMenuCategory[] | null;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** Live menu, or the last one this browser saw when OrderRestro is unreachable. */
export async function fetchLiveMenu(): Promise<LiveMenuCategory[] | null> {
  try {
    const res = await fetch("/api/menu", { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const data = (await res.json()) as { categories?: LiveMenuCategory[] };
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        try {
          localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(data.categories));
        } catch {
          /* storage unavailable: the cache is best-effort */
        }
        return data.categories;
      }
    }
  } catch {
    /* fall through to the cached copy */
  }
  return readCachedMenu();
}

export type ReservationInput = { name: string; phone: string; guestCount: number; reservedAt: string; notes?: string; requestId?: string };
export type ReservationResult =
  | { requiresCall: true; message: string; phone: string; whatsappUrl: string }
  | { requiresCall: false; id: string | null; status: string | null; guestCount: number; reservedAt: string }
  | { error: string };

async function post<T>(url: string, body: unknown, timeoutMs: number, fallback: string): Promise<T | { error: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const data = (await res.json().catch(() => null)) as T | null;
    return data ?? { error: fallback };
  } catch {
    return { error: fallback };
  }
}

export const submitReservation = (input: ReservationInput) =>
  post<ReservationResult>("/api/reservation", input, 10_000, "Something went wrong. Please call us to book.");

export type OrderInput = {
  name: string;
  phone: string;
  type: "DELIVERY" | "TAKEAWAY";
  items: { menuItemId: string; quantity: number; modifierIds?: string[]; kitchenNote?: string }[];
  notes?: string;
  address?: string;
  pincode?: string;
  place?: string;
  lat?: number;
  lng?: number;
  /** One id per checkout attempt, so a retry or double-tap cannot create a second order. */
  requestId?: string;
};
export type OrderResult =
  | { id: string | null; status: string | null; type: string }
  | { notServiceable: true; message: string; phone: string; whatsappUrl: string }
  | { error: string };

export async function submitOrder(input: OrderInput): Promise<OrderResult> {
  // One automatic retry after a dropped connection is safe: the same requestId makes OrderRestro return the first order.
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await post<OrderResult>("/api/order", input, 45_000, "");
    if (!("error" in res) || res.error) return res;
    if (!input.requestId) break;
  }
  return { error: "We couldn't reach the restaurant just now. Your order may have gone through. Please call us before ordering again." };
}
