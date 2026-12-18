import { NextResponse } from "next/server";
import { hasOrderAccess, orderingConfigured, orderrestro } from "@/lib/orderrestro-server";

export const dynamic = "force-dynamic";

type Order = { status: string; acceptance: string; fulfillment: { deliveryStatus: string | null } | null; totals: unknown };

/** Order status for the visitor who placed it (signed cookie), never anyone else. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!orderingConfigured() || !hasOrderAccess(request, id)) return new NextResponse(null, { status: 404 });
  try {
    const o = await orderrestro<Order>(`/orders/${encodeURIComponent(id)}`);
    return NextResponse.json({ status: o.status, acceptance: o.acceptance, deliveryStatus: o.fulfillment?.deliveryStatus ?? null, totals: o.totals });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
