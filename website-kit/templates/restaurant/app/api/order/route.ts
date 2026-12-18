import { NextResponse } from "next/server";
import { z } from "zod";
import { business } from "@/lib/business";
import { OrderrestroError, orderCookie, orderingConfigured, orderrestro } from "@/lib/orderrestro-server";
import { rateLimited } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const Body = z.object({
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), // one per checkout attempt: a retry can never create a second order
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/),
  type: z.enum(["DELIVERY", "TAKEAWAY"]),
  notes: z.string().trim().max(500).optional(),
  address: z.string().trim().min(5).max(300).optional(),
  pincode: z.string().trim().min(3).max(12).optional(),
  place: z.string().trim().max(200).optional(),
  items: z.array(
    z.object({
      menuItemId: z.string().min(1).max(64),
      quantity: z.number().int().min(1).max(20),
      modifierIds: z.array(z.string().min(1).max(64)).max(20).optional(),
      kitchenNote: z.string().trim().max(200).optional(),
      comboSelections: z
        .array(z.object({ componentItemId: z.string().min(1).max(64), quantity: z.number().int().min(1).max(50) }))
        .max(50)
        .optional(),
    }),
  ).min(1).max(50),
});

const whatsapp = (text: string) => `${business.whatsappHref.split("?")[0]}?text=${encodeURIComponent(text)}`;
const phoneDigits = business.phoneHref.replace(/\D/g, "");

/** Place an order. No prices are sent: OrderRestro prices it from its own menu, tax and delivery zone. */
export async function POST(request: Request) {
  if (!orderingConfigured()) return NextResponse.json({ error: "Online ordering is not available right now. Please call us." }, { status: 503 });
  const origin = request.headers.get("origin");
  const siteOrigin = new URL(process.env.SITE_URL || request.url).origin;
  if (!origin || (origin !== siteOrigin && origin !== new URL(request.url).origin)) return NextResponse.json({ error: "Please order from this website." }, { status: 403 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return NextResponse.json({ error: "Please check your order." }, { status: 400 });
  const text = await request.text();
  if (text.length > 16_000) return NextResponse.json({ error: "That order is too large." }, { status: 413 });
  const parsed = Body.safeParse((() => { try { return JSON.parse(text); } catch { return null; } })());
  if (!parsed.success) return NextResponse.json({ error: "Please check your name, phone number and items." }, { status: 400 });
  const o = parsed.data;
  if (o.type === "DELIVERY" && (!o.address || !o.pincode)) return NextResponse.json({ error: "Please add your delivery address and pin code." }, { status: 400 });

  // Per-visitor limit: one busy client must not block ordering for everyone else.
  if (rateLimited(request)) return NextResponse.json({ error: "Please wait a minute and try again." }, { status: 429 });

  try {
    const placed = await orderrestro<{ id: string; status: string; type: string }>("/orders", {
      method: "POST",
      idempotencyKey: o.requestId,
      timeoutMs: 40_000,
      body: JSON.stringify({
        type: o.type,
        customerName: o.name,
        customerPhone: o.phone,
        ...(o.type === "DELIVERY" ? { delivery: { address: [o.address, o.place].filter(Boolean).join(" — "), pincode: o.pincode } } : {}),
        ...(o.notes ? { notes: o.notes } : {}),
        items: o.items.map((i) => ({
          menuItemId: i.menuItemId,
          quantity: i.quantity,
          ...(i.modifierIds?.length ? { modifierIds: i.modifierIds } : {}),
          ...(i.kitchenNote ? { kitchenNote: i.kitchenNote } : {}),
          ...(i.comboSelections?.length ? { comboSelections: i.comboSelections } : {}),
        })),
      }),
    });
    const res = NextResponse.json({ id: placed.id, status: placed.status, type: placed.type }, { status: 201 });
    res.cookies.set(orderCookie(placed.id));
    return res;
  } catch (e) {
    if (e instanceof OrderrestroError && e.status === 409) return NextResponse.json({ error: "One of the items just became unavailable. Please reload the menu and try again." }, { status: 409 });
    // Outside every delivery zone: OrderRestro answers 400 "we do not deliver to that pincode" (only once zones are set up).
    if (e instanceof OrderrestroError && e.status === 400 && /do not deliver|not deliver/i.test(e.detail)) {
      return NextResponse.json({
        notServiceable: true,
        message: `We don't deliver to ${o.pincode} yet. Call or message us and we'll see what we can do.`,
        phone: phoneDigits,
        whatsappUrl: whatsapp(`Hello ${business.brandName}, can you deliver to ${o.pincode}?`),
      });
    }
    if (e instanceof OrderrestroError && e.status === 400) return NextResponse.json({ error: e.detail && e.detail.length < 160 ? e.detail : "Please check your order." }, { status: 400 });
    console.error("order failed", e instanceof OrderrestroError ? e.status : "network");
    return NextResponse.json({ error: "We couldn't reach the restaurant just now. Your order may have gone through. Please call us before ordering again." }, { status: 502 });
  }
}
