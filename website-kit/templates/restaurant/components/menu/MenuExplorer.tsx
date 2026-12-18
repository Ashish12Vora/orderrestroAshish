"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { menuCategories as staticMenuCategories } from "@/lib/menu";
import { fetchLiveMenu, submitOrder, type LiveMenuCategory, type LiveMenuItem, type OrderResult } from "@/lib/orderRestro";
import { ModifierSheet, type ModifierGroup } from "./ModifierSheet";
import { business, money } from "@/lib/business";
import { badgeLabel, categoryImage, dishMeta, normDish, type DishBadge } from "@/lib/dishes";
import CTAButton from "../CTAButton";
import ComboSheet, { type ComboPick } from "./ComboSheet";

type DisplayItem = {
  id: string | null; // null => not orderable (static fallback)
  name: string;
  price: number | null;
  isVeg: boolean;
  imageUrl: string | null;
  description: string | null;
  isVegan?: boolean;
  spiceLevel?: string | null;
  allergens?: string[] | null;
  allergenInformation?: {
    enabled: boolean;
    complete: boolean;
    results: { code: string; name: string; state: string }[];
  } | null;
  modifierGroups?: LiveMenuItem["modifierGroups"];
  badges: DishBadge[];
  rating: number | null;
  // Choice/fixed combo data from the Integration API menu. maxSelect > 0
  // means the visitor must pick components; 0 is a fixed recipe.
  comboMinSelect?: number | null;
  comboMaxSelect?: number | null;
  comboComponents?: { componentItemId: string; componentItem: { name: string; isVeg: boolean } }[] | null;
  // Set when the POS lists the same dish as separate "Half" and "Full" items.
  portions?: { label: "Half" | "Full"; id: string; price: number | null; modifierGroups?: LiveMenuItem["modifierGroups"] }[];
};
type DisplayCategory = { slug: string; name: string; items: DisplayItem[] };

type LoadState = "loading" | "live" | "fallback";
type Diet = "all" | "veg" | "nonveg";
type Step = "browse" | "checkout" | "submitting" | "done" | "error" | "notServiceable";

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
      <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.6" />
      <path d="M21 21l-4.35-4.35" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function PlateIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function VegMark({ vegetarian }: { vegetarian: boolean }) {
  return (
    <span
      className={`mt-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center border ${
        vegetarian ? "border-green-700" : "border-red-700"
      }`}
      aria-label={vegetarian ? "Vegetarian" : "Non-vegetarian"}
      title={vegetarian ? "Vegetarian" : "Non-vegetarian"}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${vegetarian ? "bg-green-700" : "bg-red-700"}`} />
    </span>
  );
}

function decorate(name: string, imageUrl: string | null, liveDescription?: string | null) {
  const meta = dishMeta(name);
  return {
    // Our own photography wins; POS-uploaded photos are the fallback.
    imageUrl: meta?.image ?? imageUrl,
    // The POS description is the owner's live copy and wins over template text.
    description: liveDescription ?? meta?.description ?? null,
    badges: meta?.badges ?? [],
    rating: meta?.rating ?? null,
  };
}

const PORTION_RE = /^(.*?)[\s\-–(/]*\b(half|full)\b(?:\s*plate)?\s*\)?\s*$/i;

// The POS has one price per item, so a half/full dish is entered as two items
// ("Chicken Curry Half" / "Chicken Curry Full"). Merge those into one card
// with a toggle; each portion keeps its own POS id so orders need no backend change.
function groupPortions(items: LiveMenuCategory["items"]): DisplayItem[] {
  const groups = new Map<string, { base: string; half?: LiveMenuCategory["items"][number]; full?: LiveMenuCategory["items"][number] }>();
  for (const i of items) {
    const m = i.name.trim().match(PORTION_RE);
    const base = m?.[1].trim();
    if (!m || !base) continue;
    const g = groups.get(normDish(base)) ?? { base };
    g[m[2].toLowerCase() as "half" | "full"] = i;
    groups.set(normDish(base), g);
  }
  const out: DisplayItem[] = [];
  const done = new Set<string>();
  for (const i of items) {
    const m = i.name.trim().match(PORTION_RE);
    const key = m?.[1].trim() ? normDish(m[1].trim()) : null;
    const g = key ? groups.get(key) : undefined;
    if (key && g?.half && g.full) {
      if (done.has(key)) continue;
      done.add(key);
      out.push({
        id: null,
        name: g.base,
        price: null,
        isVeg: g.full.isVeg,
        isVegan: g.full.isVegan,
        spiceLevel: g.full.spiceLevel,
        allergens: g.full.allergens,
        allergenInformation: g.full.allergenInformation,
        ...decorate(g.base, g.full.imageUrl ?? g.half.imageUrl, g.full.description ?? g.half.description),
        portions: [
          { label: "Half", id: g.half.id, price: g.half.price, modifierGroups: g.half.modifierGroups },
          { label: "Full", id: g.full.id, price: g.full.price, modifierGroups: g.full.modifierGroups },
        ],
        modifierGroups: g.full.modifierGroups,
      });
      continue;
    }
    out.push({ id: i.id, name: i.name, price: i.price, isVeg: i.isVeg, isVegan: i.isVegan, spiceLevel: i.spiceLevel, allergens: i.allergens, allergenInformation: i.allergenInformation, modifierGroups: i.modifierGroups, comboMinSelect: i.comboMinSelect, comboMaxSelect: i.comboMaxSelect, comboComponents: i.comboComponents, ...decorate(i.name, i.imageUrl, i.description) });
  }
  return out;
}

function fromLive(categories: LiveMenuCategory[]): DisplayCategory[] {
  return categories.map((c) => ({ slug: c.id, name: c.name, items: groupPortions(c.items) }));
}

function fromStatic(): DisplayCategory[] {
  return staticMenuCategories
    .filter((c) => c.items.length > 0)
    .map((c) => ({
      slug: c.slug,
      name: c.name,
      items: c.items.map((i) => ({
        id: null,
        name: i.name,
        price: i.price ?? i.fullPrice ?? null,
        isVeg: i.vegetarian,
        ...decorate(i.name, null),
      })),
    }));
}

const inputClass =
  "w-full border border-charcoal/15 bg-white px-4 py-3 text-[15px] text-charcoal outline-none transition-colors focus:border-orange focus-visible:ring-2 focus-visible:ring-orange";
const labelClass = "text-[12px] font-semibold uppercase tracking-[0.12em] text-muted";

export default function MenuExplorer() {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [categories, setCategories] = useState<DisplayCategory[]>(fromStatic());
  const checkoutRequestId = useRef<{ signature: string; id: string } | null>(null);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [diet, setDiet] = useState<Diet>("all");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartMods, setCartMods] = useState<Record<string, string[]>>({});
  const [sheet, setSheet] = useState<{ itemId: string; name: string; basePrice: number | null; groups: ModifierGroup[] } | null>(null);
  // Combo picks per BASE menu item id (choice combos only). Fixed combos take none.
  const [comboPicks, setComboPicks] = useState<Record<string, ComboPick[]>>({});
  const [comboItemId, setComboItemId] = useState<string | null>(null);
  const [portionSel, setPortionSel] = useState<Record<string, number>>({});
  const [step, setStep] = useState<Step>("browse");
  const [orderType, setOrderType] = useState<"DELIVERY" | "TAKEAWAY">(business.orderTypes[0]);
  // Where to meet the customer: a GPS fix they choose to share, and/or a landmark.
  const [geo, setGeo] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [geoState, setGeoState] = useState<"idle" | "asking" | "denied" | "error">("idle");
  const [place, setPlace] = useState("");

  function shareLocation() {
    if (!("geolocation" in navigator)) {
      setGeoState("error");
      return;
    }
    setGeoState("asking");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGeo({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) });
        setGeoState("idle");
      },
      (err) => setGeoState(err.code === err.PERMISSION_DENIED ? "denied" : "error"),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  }
  const [address, setAddress] = useState("");
  const [pincode, setPincode] = useState("");
  const doneRef = useRef<HTMLDivElement>(null);
  // The confirmation replaces the menu, so bring it into view instead of leaving the page scrolled past it.
  useEffect(() => {
    if (step === "done") doneRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [step]);
  const [result, setResult] = useState<OrderResult | null>(null);

  const [reserveSectionVisible, setReserveSectionVisible] = useState(false);

  // The cart bar is fixed to the viewport (see showCartBar below), so
  // without this it stays pinned in place even after scrolling well past
  // the menu into the Reservations section — sitting on top of, and
  // getting confused for, BookTableForm's own submit button. Hide it
  // whenever that section is actually on screen.
  useEffect(() => {
    // Watch the form, not the whole section: on a short list (e.g. a ?dish= search)
    // the section heading is on screen beside the results, and hiding the bar then
    // left no way to check out.
    const reserveSection = document.querySelector("#reserve form");
    if (!reserveSection) return;
    const observer = new IntersectionObserver(([entry]) => setReserveSectionVisible(entry.isIntersecting), {
      rootMargin: "0px 0px -10% 0px",
    });
    observer.observe(reserveSection);
    return () => observer.disconnect();
  }, []);

  // Promo cards deep-link here with ?dish=<name> — prefill the search.
  useEffect(() => {
    const dish = new URLSearchParams(window.location.search).get("dish");
    if (dish) queueMicrotask(() => setQuery(dish));
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchLiveMenu().then((live) => {
      if (cancelled) return;
      if (live && live.length > 0) {
        setCategories(fromLive(live));
        setLoadState("live");
      } else {
        setLoadState("fallback");
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const itemsById = useMemo(() => {
    const map = new Map<string, DisplayItem>();
    for (const c of categories)
      for (const i of c.items) {
        if (i.id) map.set(i.id, i);
        for (const p of i.portions ?? [])
          map.set(p.id, { ...i, id: p.id, name: `${i.name} (${p.label})`, price: p.price, portions: undefined });
      }
    return map;
  }, [categories]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories
      .filter((c) => activeCategory === "all" || c.slug === activeCategory)
      .map((c) => ({
        ...c,
        items: c.items.filter(
          (item) =>
            (!q || normDish(item.name).includes(normDish(q))) &&
            (diet === "all" || (diet === "veg") === item.isVeg)
        ),
      }))
      .filter((c) => c.items.length > 0);
  }, [query, activeCategory, categories, diet]);

  const cartEntries = Object.entries(cart).filter(([, qty]) => qty > 0);
  const baseIdOf = (lineKey: string) => lineKey.split(":")[0];
  const lineUnitPrice = (lineKey: string) => {
    const base = itemsById.get(baseIdOf(lineKey));
    let price = base?.price ?? 0;
    for (const modId of cartMods[lineKey] ?? []) {
      for (const g of base?.modifierGroups ?? []) {
        const m = g.modifiers.find((x) => x.id === modId);
        if (m) price += Number(m.priceAdjustment) || 0;
      }
    }
    return price;
  };
  const modifierNamesOf = (lineKey: string): string[] => {
    const base = itemsById.get(baseIdOf(lineKey));
    const names: string[] = [];
    for (const modId of cartMods[lineKey] ?? []) {
      for (const g of base?.modifierGroups ?? []) {
        const m = g.modifiers.find((x) => x.id === modId);
        if (m) names.push(m.name);
      }
    }
    return names;
  };
  const total = cartEntries.reduce((sum, [id, qty]) => sum + lineUnitPrice(id) * qty, 0);
  const itemCount = cartEntries.reduce((sum, [, qty]) => sum + qty, 0);

  // Checkout/confirmation replace the menu and shorten the page, which leaves the
  // viewport parked on the Reservations section below. Bring the order section
  // back into view whenever the step changes (not on first render).
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    document.getElementById("order")?.scrollIntoView({ block: "start" });
  }, [step]);

  // Safety net: a choice combo in the cart without picks would be refused
  // by the server, so checkout stays unavailable until picks are chosen.
  const hasUnpickedCombo = cartEntries.some(([lineKey]) => {
    const baseId = baseIdOf(lineKey);
    const it = itemsById.get(baseId);
    return !!it && (it.comboMaxSelect ?? 0) > 0 && !!it.comboComponents?.length && !comboPicks[baseId]?.length;
  });
  const showCartBar = loadState === "live" && itemCount > 0 && step === "browse" && !reserveSectionVisible;
  const cartBarRef = useRef<HTMLDivElement>(null);

  // The cart bar below is fixed to the viewport so it's reachable from
  // anywhere on the page, but that means it permanently covers a strip at
  // the bottom of the screen — including, once a shopper scrolls past the
  // menu, the page footer and its contact links, with no way to scroll
  // those fully clear of it. Reserving that height on the actual
  // scrollable document (not just this component's own markup, since the
  // footer is a separate sibling rendered by the root layout) keeps
  // everything reachable.
  //
  // body already carries its own pb-16 (lg:pb-0) in the root layout to
  // clear MobileBottomBar, the site's persistent fixed nav on mobile —
  // this bar sits above that one (see bottom-16 lg:bottom-0 below), not
  // on top of it, so the space this effect adds has to stack with that
  // existing padding, not replace it. Measuring the bar's real rendered
  // height (via ResizeObserver, not a guessed constant) and reading
  // body's current padding from getComputedStyle before touching it is
  // what makes that addition correct at every breakpoint.
  useEffect(() => {
    if (!showCartBar || !cartBarRef.current) return;
    const bar = cartBarRef.current;
    const previous = document.body.style.paddingBottom;
    const basePadding = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;

    const applyPadding = () => {
      document.body.style.paddingBottom = `${basePadding + bar.getBoundingClientRect().height}px`;
    };
    applyPadding();

    const observer = new ResizeObserver(applyPadding);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      document.body.style.paddingBottom = previous;
    };
  }, [showCartBar]);

  function setQty(id: string, qty: number) {
    setCart((prev) => {
      const next = { ...prev, [id]: Math.max(0, Math.min(20, qty)) };
      if (next[id] === 0) {
        // Dropping every variant of a combo also drops its picks, so a later
        // re-add starts from a clean slate instead of reviving old picks.
        const base = baseIdOf(id);
        if (!Object.keys(next).some((k) => baseIdOf(k) === base && next[k] > 0)) {
          setComboPicks((cp) => {
            const rest = { ...cp };
            delete rest[base];
            return rest;
          });
        }
      }
      return next;
    });
  }

  function confirmCombo(lineKeyOrId: string, picks: ComboPick[]) {
    const base = baseIdOf(lineKeyOrId);
    setComboPicks((prev) => ({ ...prev, [base]: picks }));
    setQty(lineKeyOrId, Math.max(1, cart[lineKeyOrId] ?? 0));
    setComboItemId(null);
  }

  function comboSummary(id: string): string | null {
    const picks = comboPicks[id];
    if (!picks?.length) return null;
    const it = itemsById.get(id);
    const parts = picks
      .map((p) => {
        const name = it?.comboComponents?.find((c) => c.componentItemId === p.componentItemId)?.componentItem.name;
        return name ? `${p.quantity} × ${name}` : null;
      })
      .filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }

  async function handleCheckout(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setStep("submitting");
    const order = {
      name: String(data.get("name") || ""),
      phone: String(data.get("phone") || ""),
      type: orderType,
      items: cartEntries.map(([lineKey, quantity]) => {
        const baseId = baseIdOf(lineKey);
        return {
          menuItemId: baseId,
          quantity,
          ...(cartMods[lineKey]?.length ? { modifierIds: cartMods[lineKey] } : {}),
          ...(comboPicks[baseId]?.length ? { comboSelections: comboPicks[baseId] } : {}),
        };
      }),
      notes: String(data.get("notes") || "") || undefined,
      ...(orderType === "DELIVERY" ? { address, pincode } : {}),
      ...(geo ? { lat: Math.round(geo.lat * 1e6) / 1e6, lng: Math.round(geo.lng * 1e6) / 1e6 } : {}),
      ...(place.trim() ? { place: place.trim().slice(0, 200) } : {}),
    };
    // Retrying the same order reuses its id (no duplicate); changing anything makes a new one.
    const signature = JSON.stringify(order);
    if (checkoutRequestId.current?.signature !== signature) {
      checkoutRequestId.current = { signature, id: crypto.randomUUID() };
    }
    const res = await submitOrder({ ...order, requestId: checkoutRequestId.current.id });
    if (!("error" in res) && !("notServiceable" in res)) {
      checkoutRequestId.current = null;
    }
    setResult(res);
    setStep("notServiceable" in res ? "notServiceable" : "error" in res ? "error" : "done");
  }

  if (step === "done" && result && !("error" in result)) {
    return (
      <div ref={doneRef} className="flex scroll-mt-28 flex-col items-center gap-4 py-16 text-center">
        <span className="text-[13px] font-semibold uppercase tracking-[0.2em] text-orange">Order Placed</span>
        <p className="max-w-md text-[16px] leading-relaxed text-charcoal">
          Thank you — your order has been sent to the kitchen. We will confirm it shortly.
        </p>
        <button
          type="button"
          onClick={() => {
            setCart({});
            setCartMods({});
            setResult(null);
            setAddress("");
            setPincode("");
            setPlace("");
            setGeo(null);
            setStep("browse");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          className="inline-flex items-center gap-2.5 bg-orange px-8 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#e55f00]"
        >
          Return to Home
        </button>
        <a href={business.phoneHref} className="text-[15px] font-semibold text-orange hover:underline">
          Call us: {business.phone}
        </a>
      </div>
    );
  }

  if (step === "notServiceable" && result && "notServiceable" in result) {
    return (
      <div className="flex flex-col items-center gap-6 py-16 text-center">
        <p className="max-w-md text-[16px] leading-relaxed text-charcoal">{result.message}</p>
        <div className="flex flex-wrap justify-center gap-4">
          <CTAButton href={result.whatsappUrl} variant="primary" external>
            Message on WhatsApp
          </CTAButton>
          <CTAButton href={business.phoneHref} variant="secondary">
            Call {business.phone}
          </CTAButton>
        </div>
        <button type="button"
          onClick={() => setStep("checkout")}
          className="text-[13px] uppercase tracking-[0.1em] text-muted underline underline-offset-4 hover:text-orange"
        >
          Try a different order
        </button>
      </div>
    );
  }

  if (step === "error" && result && "error" in result) {
    return (
      <div className="flex flex-col items-center gap-6 py-16 text-center">
        <p className="max-w-md text-[16px] leading-relaxed text-charcoal">{result.error}</p>
        <div className="flex flex-wrap justify-center gap-4">
          <CTAButton href={business.phoneHref} variant="primary">
            Call {business.phone}
          </CTAButton>
          <button type="button"
            onClick={() => setStep("browse")}
            className="text-[13px] uppercase tracking-[0.1em] text-muted underline underline-offset-4 hover:text-orange"
          >
            Back to menu
          </button>
        </div>
      </div>
    );
  }

  if (step === "checkout" || step === "submitting") {
    return (
      <div className="mx-auto flex w-full max-w-lg flex-col gap-6 py-10">
        <div className="flex flex-col gap-3 border-b border-charcoal/10 pb-4">
          <ul className="flex flex-col gap-1.5 text-[14px] text-charcoal">
            {cartEntries.map(([id, qty]) => {
              const it = itemsById.get(baseIdOf(id));
              if (!it) return null;
              const modNames = modifierNamesOf(id);
              return (
                <li key={id} className="flex justify-between gap-4">
                  <span>
                    {qty} × {it.name}
                    {modNames.length ? <span className="text-muted"> ({modNames.join(", ")})</span> : null}
                    {comboSummary(baseIdOf(id)) && <span className="block text-[12px] font-normal text-muted">{comboSummary(baseIdOf(id))}</span>}
                  </span>
                  <span className="tabular-nums text-muted">{money(lineUnitPrice(id) * qty)}</span>
                </li>
              );
            })}
          </ul>
          <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-muted">
            {itemCount} item{itemCount === 1 ? "" : "s"} · {money(total)}
          </p>
        </div>
        <form onSubmit={handleCheckout} className="flex flex-col gap-6">
          {business.orderTypes.length > 1 ? (
            <div role="radiogroup" aria-label="Order type" className="flex w-fit rounded-full border border-charcoal/15 bg-white p-1">
              {business.orderTypes.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={orderType === t}
                  onClick={() => setOrderType(t)}
                  className={`rounded-full px-5 py-2 text-[13px] font-semibold uppercase tracking-[0.1em] transition-colors ${
                    orderType === t ? "bg-charcoal text-ivory" : "text-charcoal/70 hover:text-orange"
                  }`}
                >
                  {t === "DELIVERY" ? "Delivery" : "Pickup"}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-orange">
              Online orders · {orderType === "DELIVERY" ? "Home delivery" : "Pickup"}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="oc-name" className={labelClass}>
                Name
              </label>
              <input id="oc-name" name="name" required className={inputClass} autoComplete="name" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="oc-phone" className={labelClass}>
                Phone Number
              </label>
              <input id="oc-phone" name="phone" type="tel" required className={inputClass} autoComplete="tel" />
            </div>
          </div>
          {orderType === "DELIVERY" && (
            <div className="flex flex-col gap-4 border border-charcoal/10 bg-charcoal/[0.02] p-4">
              <label htmlFor="oc-address" className={labelClass}>
                Delivery Address
              </label>
              <textarea
                id="oc-address"
                required
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className={inputClass}
                placeholder="House/flat, street, landmark — please type or paste your full address"
              />
              <div className="flex flex-col gap-2 sm:w-48">
                <label htmlFor="oc-pincode" className={labelClass}>
                  Pin Code
                </label>
                <input
                  id="oc-pincode"
                  required
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  className={inputClass}
                  inputMode="numeric"
                  maxLength={6}
                />
              </div>
              <div className="flex flex-col gap-3 border-t border-charcoal/10 pt-4">
                <p className={labelClass}>Help the rider find you</p>
                {geo ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border border-green-700/30 bg-green-700/5 px-4 py-3 text-[14px] text-charcoal">
                    <span>
                      <span aria-hidden>✓ </span>Your current location is attached (about {geo.accuracy} m accurate)
                    </span>
                    <button
                      type="button"
                      onClick={() => setGeo(null)}
                      className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted underline underline-offset-4 hover:text-orange"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={shareLocation}
                    disabled={geoState === "asking"}
                    className="inline-flex items-center justify-center gap-2 border border-orange px-5 py-3 text-[13px] font-semibold uppercase tracking-[0.1em] text-orange transition-colors hover:bg-orange hover:text-white disabled:opacity-60"
                  >
                    {geoState === "asking" ? "Finding your location…" : "Send my current location"}
                  </button>
                )}
                {geoState === "denied" && (
                  <p role="alert" className="text-[13px] text-charcoal">
                    Location is blocked for this site. Allow it in your browser settings, or just type a landmark below.
                  </p>
                )}
                {geoState === "error" && (
                  <p role="alert" className="text-[13px] text-charcoal">
                    We couldn&apos;t get your location. Type a landmark below instead.
                  </p>
                )}
                <div className="flex flex-col gap-2">
                  <label htmlFor="oc-place" className={labelClass}>
                    Place or landmark (optional)
                  </label>
                  <input
                    id="oc-place"
                    value={place}
                    onChange={(e) => setPlace(e.target.value)}
                    className={inputClass}
                    maxLength={200}
                    placeholder="e.g. Opposite the post office, blue gate"
                  />
                </div>
                <p className="text-[12px] text-muted">
                  Your location is used only to deliver this order and is shared only if you tap the button.
                </p>
              </div>
              <p className="text-[12px] text-muted">
                We currently deliver to pin code {business.deliveryPincodes}. Please enter your
                address accurately — we call to confirm before dispatch.
              </p>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <label htmlFor="oc-notes" className={labelClass}>
              Notes (optional)
            </label>
            <textarea id="oc-notes" name="notes" rows={2} className={inputClass} />
          </div>
          {total < business.minOnlineOrder && (
            <p role="alert" className="border border-orange/40 bg-orange/5 px-4 py-3 text-[13px] text-charcoal">
              Online orders start at {money(business.minOnlineOrder)}. Your items come to {money(total)} — add{" "}
              {money(business.minOnlineOrder - total)} more to place the order.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              disabled={step === "submitting" || total < business.minOnlineOrder}
              className="inline-flex items-center gap-2.5 bg-orange px-8 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#e55f00] disabled:opacity-60"
            >
              {step === "submitting" ? "Placing Order..." : `Place Order · ${money(total)}`}
            </button>
            <button
              type="button"
              onClick={() => setStep("browse")}
              className="text-[13px] uppercase tracking-[0.1em] text-muted underline underline-offset-4 hover:text-orange"
            >
              Back
            </button>
          </div>
        </form>
      </div>
    );
  }

  const dietOptions: { key: Diet; label: string }[] = [
    { key: "all", label: "All" },
    { key: "veg", label: "Veg" },
    { key: "nonveg", label: "Non-Veg" },
  ];
  return (
    <div className={showCartBar ? "pb-24" : undefined}>
      <div className="flex flex-col gap-5 border-b border-charcoal/10 pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative w-full sm:max-w-md">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon />
            </span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes..."
              aria-label="Search dishes"
              className="w-full rounded-full border border-charcoal/15 bg-white py-3.5 pl-11 pr-4 text-[15px] text-charcoal outline-none transition-colors focus:border-orange focus-visible:ring-2 focus-visible:ring-orange"
            />
          </div>
          <div
            role="radiogroup"
            aria-label="Dietary filter"
            className="flex w-fit rounded-full border border-charcoal/15 bg-white p-1"
          >
            {dietOptions.map((o) => (
              <button
                key={o.key}
                type="button"
                role="radio"
                aria-checked={diet === o.key}
                onClick={() => setDiet(o.key)}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
                  diet === o.key ? "bg-charcoal text-ivory" : "text-charcoal/70 hover:text-orange"
                }`}
              >
                {o.key !== "all" && (
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${o.key === "veg" ? "bg-green-600" : "bg-red-600"}`}
                    aria-hidden="true"
                  />
                )}
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div
          className="grid grid-cols-5 gap-x-2 gap-y-4 sm:grid-cols-7 lg:grid-cols-9"
          role="tablist"
          aria-label="Menu categories"
        >
          {[{ slug: "all", name: "All", imageUrl: null as string | null }, ...categories.map((c) => ({ slug: c.slug, name: c.name, imageUrl: categoryImage(c.name) }))].map(
            (c) => {
              const on = activeCategory === c.slug;
              return (
                <button type="button"
                  key={c.slug}
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActiveCategory(c.slug)}
                  className="group flex flex-col items-center gap-1.5 text-center"
                >
                  <span
                    className={`relative flex aspect-square w-full max-w-[84px] items-center justify-center overflow-hidden rounded-full bg-orange/10 ring-2 ring-offset-2 ring-offset-ivory transition-all ${
                      on ? "ring-orange" : "ring-transparent group-hover:ring-orange/40"
                    }`}
                  >
                    {c.imageUrl ? (
                      <Image src={c.imageUrl} alt="" fill sizes="84px" className="object-cover" />
                    ) : (
                      <PlateIcon className="h-1/2 w-1/2 text-orange" />
                    )}
                  </span>
                  <span
                    className={`text-[12px] font-semibold leading-tight sm:text-[13px] ${
                      on ? "text-orange" : "text-charcoal/80"
                    }`}
                  >
                    {c.name}
                  </span>
                </button>
              );
            }
          )}
        </div>
      </div>

      {loadState === "fallback" && (
        <p className="mt-6 text-[14px] text-muted">
          Live ordering is temporarily unavailable — the menu below is for browsing. Please call{" "}
          <a href={business.phoneHref} className="text-orange underline underline-offset-2">
            {business.phone}
          </a>{" "}
          to order.
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="py-16 text-center text-muted">No dishes match your search.</p>
      ) : (
        <div className="flex flex-col gap-14 py-10">
          {filtered.map((category) => (
            <div key={category.slug} id={category.slug} className="scroll-mt-28">
              <div className="mb-6 flex items-center gap-4">
                <h3 className="font-display text-[28px] text-charcoal sm:text-[32px]">{category.name}</h3>
                <span className="text-[13px] text-muted">{category.items.length}</span>
                <span className="h-px flex-1 bg-charcoal/15" />
              </div>

              <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
                {category.items.map((item) => {
                  const portions = item.portions;
                  const sel = portions ? Math.min(portionSel[item.name] ?? portions.length - 1, portions.length - 1) : 0;
                  const activeId = portions ? portions[sel].id : item.id;
                  const activePrice = portions ? portions[sel].price : item.price;
                  const activeName = portions ? `${item.name} (${portions[sel].label})` : item.name;
                  const qty = activeId ? cart[activeId] ?? 0 : 0;
                  // The card stepper manages the default variant (plain item
                  // id line); modifier variants are separate composite lines.
                  const defaultQty = activeId ? cartEntries.filter(([k]) => baseIdOf(k) === activeId).reduce((s, [, q]) => s + q, 0) : 0;
                  const activeGroups = portions ? portions[sel].modifierGroups : item.modifierGroups;
                  const allergenInfo = item.allergenInformation;
                  const allergenNames = allergenInfo?.enabled
                    ? allergenInfo.results.filter((r) => r.state === "PRESENT" || r.state === "MAY_CONTAIN").map((r) => r.name)
                    : (item.allergens ?? []);
                  const spiceLabel =
                    item.spiceLevel === "MILD" ? "Mild" :
                    item.spiceLevel === "MEDIUM" ? "Medium" :
                    item.spiceLevel === "HOT" ? "Hot" :
                    item.spiceLevel === "EXTRA_HOT" ? "Extra hot" : null;
                  const metaParts = [
                    item.isVegan ? "Vegan" : null,
                    spiceLabel,
                    allergenNames.length ? `Contains: ${allergenNames.join(", ")}` : null,
                    allergenInfo?.enabled && !allergenInfo.complete ? "Allergen info may be incomplete" : null,
                  ].filter(Boolean);
                  // Choice combo (maxSelect > 0): the visitor must pick components
                  // before it can be added; fixed combos order directly.
                  const isChoiceCombo = !portions && (item.comboMaxSelect ?? 0) > 0 && !!item.comboComponents?.length;
                  return (
                    <li
                      key={item.id ?? item.name}
                      id={item.id ? `item-${item.id}` : undefined}
                      className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-[0_8px_24px_-16px_rgba(23,20,17,0.35)] ring-1 ring-charcoal/5"
                    >
                      <div className="relative aspect-square w-full overflow-hidden bg-gradient-to-br from-orange/10 to-charcoal/5">
                        {item.imageUrl ? (
                          <Image
                            src={item.imageUrl}
                            alt={item.name}
                            fill
                            sizes="(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 46vw"
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-orange/40">
                            <PlateIcon className="h-14 w-14" />
                          </div>
                        )}
                        {item.badges[0] && (
                          <span className="absolute left-2.5 top-2.5 rounded-full bg-orange px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-white shadow-md">
                            {badgeLabel[item.badges[0]]}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col gap-1.5 p-3.5 sm:p-4">
                        <div className="flex items-start gap-2">
                          <VegMark vegetarian={item.isVeg} />
                          <p className="text-[15px] font-semibold leading-snug text-charcoal sm:text-[16px]">
                            {item.name}
                          </p>
                        </div>
                        {item.rating != null && (
                          <p className="text-[12px] font-semibold text-green-700">★ {item.rating.toFixed(1)}</p>
                        )}
                        {item.description && (
                          <p className="line-clamp-2 text-[13px] leading-snug text-muted">{item.description}</p>
                        )}
                        {metaParts.length > 0 && (
                          <p className="text-[12px] leading-snug text-muted">{metaParts.join(" · ")}</p>
                        )}
                        {portions && (
                          <div role="radiogroup" aria-label={`${item.name} portion`} className="mt-auto flex rounded-lg border border-charcoal/15 p-0.5 pt-0.5">
                            {portions.map((p, idx) => (
                              <button
                                key={p.id}
                                type="button"
                                role="radio"
                                aria-checked={sel === idx}
                                onClick={() => setPortionSel((prev) => ({ ...prev, [item.name]: idx }))}
                                className={`flex-1 rounded-md px-2 py-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] transition-colors ${
                                  sel === idx ? "bg-charcoal text-ivory" : "text-charcoal/70 hover:text-orange"
                                }`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className={`${portions ? "" : "mt-auto "}flex items-center justify-between gap-2 pt-3`}>
                          <span className="text-[15px] font-semibold text-charcoal">
                            {activePrice != null ? money(activePrice) : ""}
                          </span>
                          {activeId ? (
                            isChoiceCombo && !comboPicks[activeId as string]?.length ? (
                              <button
                                type="button"
                                aria-label={`Choose items for ${activeName}`}
                                onClick={() => setComboItemId(activeId as string)}
                                className="rounded-lg border border-orange bg-orange/5 px-5 py-1.5 text-[13px] font-bold uppercase tracking-[0.08em] text-orange transition-colors hover:bg-orange hover:text-white"
                              >
                                Choose items
                              </button>
                            ) : qty === 0 ? (
                              <button
                                type="button"
                                aria-label={`Add ${activeName} to order`}
                                onClick={() => {
                                  if (activeGroups?.length) {
                                    setSheet({ itemId: activeId as string, name: activeName, basePrice: activePrice, groups: activeGroups });
                                  } else {
                                    setQty(activeId as string, 1);
                                  }
                                }}
                                className="rounded-lg border border-orange bg-orange/5 px-5 py-1.5 text-[13px] font-bold uppercase tracking-[0.08em] text-orange transition-colors hover:bg-orange hover:text-white"
                              >
                                Add +
                              </button>
                            ) : (
                              <div className="flex items-center overflow-hidden rounded-lg bg-orange text-white">
                                <button
                                  type="button"
                                  aria-label={`Remove one ${activeName}`}
                                  onClick={() => setQty(activeId as string, qty - 1)}
                                  className="h-8 w-8 text-[16px] transition-colors hover:bg-[#e55f00]"
                                >
                                  −
                                </button>
                                <span className="w-6 text-center text-[14px] font-semibold tabular-nums">{qty}</span>
                                <button
                                  type="button"
                                  aria-label={`Add one more ${activeName}`}
                                  onClick={() => setQty(activeId as string, qty + 1)}
                                  className="h-8 w-8 text-[16px] transition-colors hover:bg-[#e55f00]"
                                >
                                  +
                                </button>
                              </div>
                            )
                          ) : (
                            <a
                              href={business.phoneHref}
                              className="text-[12px] font-semibold uppercase tracking-[0.08em] text-orange underline-offset-4 hover:underline"
                            >
                              Call to order
                            </a>
                          )}
                          {isChoiceCombo && defaultQty > 0 && (
                            <button
                              type="button"
                              aria-label={`Change items for ${activeName}`}
                              onClick={() => setComboItemId(activeId as string)}
                              className="text-[12px] font-semibold uppercase tracking-[0.08em] text-orange underline underline-offset-4 hover:text-[#e55f00]"
                            >
                              Change items
                            </button>
                          )}
                        </div>
                        {isChoiceCombo && defaultQty > 0 && comboSummary(activeId as string) && (
                          <p className="px-4 pb-3 text-[12px] text-muted">{comboSummary(activeId as string)}</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Pinned to the actual viewport, not "sticky" within this section —
          sticky only engages once its own scroll position nears the bottom
          of a long menu, so with two columns of categories above it a
          shopper had to scroll through the whole menu before Checkout ever
          appeared. Fixed positioning makes it reachable the moment an item
          is added, from anywhere on the page. */}
      {showCartBar && (
        <div
          ref={cartBarRef}
          className="fixed inset-x-0 bottom-16 z-30 border-t border-charcoal/15 bg-ivory/95 px-4 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] backdrop-blur [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 lg:bottom-0"
        >
          <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-4">
            <span className="text-[14px] font-semibold text-charcoal">
              {itemCount} item{itemCount === 1 ? "" : "s"} · {money(total)}
            </span>
            <button type="button"
              disabled={hasUnpickedCombo}
              onClick={() => setStep("checkout")}
              className="inline-flex items-center gap-2.5 bg-orange px-6 py-3 text-[13px] font-semibold uppercase tracking-[0.14em] text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#e55f00] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
            >
              Checkout
            </button>
          </div>
          {hasUnpickedCombo && (
            <p className="mx-auto mt-2 w-full max-w-lg text-[12px] text-muted" role="status">
              Choose items for the combo in your cart to continue.
            </p>
          )}
        </div>
      )}
      {sheet && (
        <ModifierSheet
          name={sheet.name}
          basePrice={sheet.basePrice}
          groups={sheet.groups}
          onClose={() => setSheet(null)}
          onConfirm={(modifierIds) => {
            const sorted = [...modifierIds].sort();
            const key = sorted.length ? `${sheet.itemId}:${sorted.join("+")}` : sheet.itemId;
            setCartMods((prev) => ({ ...prev, [key]: sorted }));
            setQty(key, (cart[key] ?? 0) + 1);
            setSheet(null);
          }}
        />
      )}

      {comboItemId && categories.length > 0 && (() => {
        const liveItem = categories
          .flatMap((c) => c.items)
          .find((i) => i.id === comboItemId);
        if (!liveItem) return null;
        const asLive: LiveMenuItem = {
          id: liveItem.id as string,
          name: liveItem.name,
          price: liveItem.price,
          isVeg: liveItem.isVeg,
          imageUrl: liveItem.imageUrl,
          comboMinSelect: liveItem.comboMinSelect,
          comboMaxSelect: liveItem.comboMaxSelect,
          comboComponents: liveItem.comboComponents,
        };
        return (
          <ComboSheet
            item={asLive}
            initial={comboPicks[comboItemId] ?? []}
            onConfirm={(picks) => confirmCombo(comboItemId, picks)}
            onClose={() => setComboItemId(null)}
          />
        );
      })()}
    </div>
  );
}
