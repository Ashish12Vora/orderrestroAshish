import { NextResponse } from "next/server";
import { z } from "zod";
import { business } from "@/lib/business";
import { OrderrestroError, orderingConfigured, orderrestro } from "@/lib/orderrestro-server";
import { rateLimited } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().min(6).max(30),
  guestCount: z.number().int().min(1).max(100),
  reservedAt: z.string().datetime(),
  notes: z.string().trim().max(500).optional(),
  // One per booking attempt: a retry returns the original booking instead of a second one.
  requestId: z.string().trim().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
});

const phoneDigits = business.phoneHref.replace(/\D/g, "");

/** Book a table. Parties above the location's online cap are told to call. */
export async function POST(request: Request) {
  if (!orderingConfigured()) return NextResponse.json({ error: "Booking is not available right now. Please call us." }, { status: 503 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return NextResponse.json({ error: "Please check your details, date and time." }, { status: 400 });
  const text = await request.text();
  if (text.length > 4_000) return NextResponse.json({ error: "That booking is too large." }, { status: 413 });
  const parsed = Body.safeParse((() => { try { return JSON.parse(text); } catch { return null; } })());
  if (!parsed.success) return NextResponse.json({ error: "Please check your details, date and time." }, { status: 400 });
  if (rateLimited(request)) return NextResponse.json({ error: "Please wait a minute and try again." }, { status: 429 });
  const r = parsed.data;
  try {
    const booked = await orderrestro<{ id?: string; status?: string }>("/reservations", {
      method: "POST",
      idempotencyKey: r.requestId,
      body: JSON.stringify({ customerName: r.name, phone: r.phone, guestCount: r.guestCount, reservedAt: r.reservedAt, ...(r.notes ? { specialRequests: r.notes } : {}) }),
    });
    return NextResponse.json({ requiresCall: false, id: booked.id ?? null, status: booked.status ?? null, guestCount: r.guestCount, reservedAt: r.reservedAt }, { status: 201 });
  } catch (e) {
    if (e instanceof OrderrestroError && e.status === 400 && /call the restaurant|limited to/i.test(e.detail)) {
      return NextResponse.json({
        requiresCall: true,
        message: e.detail,
        phone: phoneDigits,
        whatsappUrl: `${business.whatsappHref.split("?")[0]}?text=${encodeURIComponent(`Hello ${business.brandName}, I'd like to book a table for ${r.guestCount}.`)}`,
      });
    }
    if (e instanceof OrderrestroError && e.status === 400) return NextResponse.json({ error: e.detail && e.detail.length < 160 ? e.detail : "Please check your details, date and time." }, { status: 400 });
    return NextResponse.json({ error: "Something went wrong. Please call us to book." }, { status: 502 });
  }
}
