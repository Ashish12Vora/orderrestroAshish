import { NextResponse } from "next/server";
import { orderingConfigured, orderrestro } from "@/lib/orderrestro-server";

export const dynamic = "force-dynamic";

/** Delivery fee / minimum / ETA for a pincode, straight from the restaurant's delivery zones. */
export async function GET(request: Request) {
  const pincode = new URL(request.url).searchParams.get("pincode")?.trim() ?? "";
  if (!orderingConfigured() || !/^[A-Za-z0-9 -]{3,12}$/.test(pincode)) return NextResponse.json({ deliverable: false }, { status: 400 });
  try {
    return NextResponse.json(await orderrestro(`/delivery-quote?pincode=${encodeURIComponent(pincode)}`));
  } catch {
    return NextResponse.json({ deliverable: false }, { status: 502 });
  }
}
