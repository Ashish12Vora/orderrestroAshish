import { orderingConfigured, orderrestro } from '../../../lib/orderrestro.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let cache = { at: 0, body: null };

export async function GET() {
  if (!orderingConfigured()) return Response.json({ message: 'Online ordering is not available right now.' }, { status: 503 });
  if (cache.body && Date.now() - cache.at < 30_000) return Response.json(cache.body, { headers: { 'Cache-Control': 'no-store' } });
  try {
    const menu = await orderrestro('/menu');
    const body = {
      categories: menu.categories
        .map((c) => ({ id: c.id, name: c.name, items: c.items.map((i) => ({ id: i.id, name: i.name, description: i.description ?? null, price: Number(i.price), isVeg: Boolean(i.isVeg), isVegan: Boolean(i.isVegan), spiceLevel: i.spiceLevel ?? null, allergens: i.allergens ?? null, allergenInformation: i.allergenInformation ?? null, availableFrom: i.availableFrom ?? null, availableTo: i.availableTo ?? null, imageUrl: i.imageUrl ?? null, modifierGroups: i.modifierGroups ?? null, pausedUntil: i.pausedUntil || null })) }))
        .filter((c) => c.items.length),
    };
    cache = { at: Date.now(), body };
    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ message: 'The menu could not be loaded. Please try again in a moment.' }, { status: 502 });
  }
}
