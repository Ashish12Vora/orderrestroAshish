import { NextResponse } from "next/server";
import { orderingConfigured, orderrestro } from "@/lib/orderrestro-server";

export const dynamic = "force-dynamic";

type RawMenu = {
  categories: {
    id: string;
    name: string;
    items: {
      id: string;
      name: string;
      description?: string | null;
      price: string | number | null;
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
      pausedUntil?: string | null;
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
    }[];
  }[];
};

let cache: { at: number; body: unknown } | null = null;

/** Live menu from OrderRestro: only items the owner switched on under "Show on website". */
export async function GET() {
  if (!orderingConfigured()) return NextResponse.json({ message: "Online ordering is not configured." }, { status: 503 });
  if (cache && Date.now() - cache.at < 30_000) return NextResponse.json(cache.body);
  try {
    const menu = await orderrestro<RawMenu>("/menu");
    const now = Date.now();
    const body = {
      categories: menu.categories
        .map((c) => ({
          id: c.id,
          name: c.name,
          items: c.items
            .filter((i) => !i.pausedUntil || new Date(i.pausedUntil).getTime() <= now)
            .map((i) => ({
            id: i.id,
            name: i.name,
            description: i.description ?? null,
            price: i.price == null ? null : Number(i.price),
            isVeg: Boolean(i.isVeg),
            isVegan: Boolean(i.isVegan),
            spiceLevel: i.spiceLevel ?? null,
            allergens: i.allergens ?? null,
            allergenInformation: i.allergenInformation ?? null,
            availableFrom: i.availableFrom ?? null,
            availableTo: i.availableTo ?? null,
            imageUrl: i.imageUrl ?? null,
            comboMinSelect: i.comboMinSelect ?? null,
            comboMaxSelect: i.comboMaxSelect ?? null,
            comboComponents: i.comboComponents ?? null,
            modifierGroups: i.modifierGroups ?? null,
          })),
        }))
        .filter((c) => c.items.length > 0),
    };
    cache = { at: Date.now(), body };
    return NextResponse.json(body);
  } catch {
    return NextResponse.json({ message: "The menu could not be loaded." }, { status: 502 });
  }
}
