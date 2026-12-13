import { createHmac, timingSafeEqual } from 'node:crypto';

/* Server-only client for the cafe's OrderRestro. The key never reaches the browser.
   Env: ORDERRESTRO_URL, ORDERRESTRO_API_KEY, ORDERRESTRO_LOCATION_ID, ORDER_COOKIE_SECRET (see .env.example). */
const base = () => `${(process.env.ORDERRESTRO_URL || '').replace(/\/$/, '')}/api/v1/integrations`;
const loc = () => process.env.ORDERRESTRO_LOCATION_ID || '';
export const orderingConfigured = () => Boolean(process.env.ORDERRESTRO_URL && process.env.ORDERRESTRO_API_KEY && loc() && process.env.ORDER_COOKIE_SECRET);

export class OrderrestroError extends Error {
  constructor(status, code) { super(`OrderRestro ${status}`); this.status = status; this.code = code; }
}

export async function orderrestro(path, { idempotencyKey, ...init } = {}) {
  const res = await fetch(`${base()}/locations/${loc()}${path}`, {
    ...init,
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${process.env.ORDERRESTRO_API_KEY}`, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
  });
  if (!res.ok) {
    let code = '';
    try { code = (await res.json())?.code || ''; } catch {}
    throw new OrderrestroError(res.status, code);
  }
  return res.json();
}

const sign = (id) => {
  const secret = process.env.ORDER_COOKIE_SECRET;
  if (!secret) throw new Error('ORDER_COOKIE_SECRET is not set');
  return createHmac('sha256', secret).update(id).digest('base64url');
};
// A `Secure` cookie is silently dropped by browsers on plain `http://`
// origins, including the default LAN setup this template ships with
// (Docker over HTTP). Default to false; opt in with COOKIE_SECURE=true
// once the site is actually served over HTTPS.
export const orderCookie = (id) => ({ name: `ord_${id}`, value: sign(id), httpOnly: true, secure: process.env.COOKIE_SECURE === 'true', sameSite: 'lax', path: '/api/order', maxAge: 60 * 60 * 24 });
export function hasOrderAccess(request, id) {
  const jar = request.headers.get('cookie') || '';
  const got = jar.split(/;\s*/).find((c) => c.startsWith(`ord_${id}=`))?.slice(`ord_${id}=`.length) || '';
  const want = sign(id);
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/* Live prices and availability for the public menu page, keyed by item name. Falls back to the printed menu (null) on any failure. */
export async function liveMenu() {
  if (!orderingConfigured()) return null;
  try {
    const res = await fetch(`${base()}/locations/${loc()}/menu`, { headers: { Authorization: `Bearer ${process.env.ORDERRESTRO_API_KEY}` }, next: { revalidate: 60 }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const m = await res.json();
    const out = new Map();
    for (const c of m.categories) for (const i of c.items) out.set(i.name, { id: i.id, price: Number(i.price), paused: Boolean(i.pausedUntil && new Date(i.pausedUntil) > new Date()), description: i.description ?? null, isVegan: Boolean(i.isVegan), spiceLevel: i.spiceLevel ?? null, allergens: i.allergens ?? null, allergenInformation: i.allergenInformation ?? null, imageUrl: i.imageUrl ?? null, modifierGroups: i.modifierGroups ?? null });
    return out;
  } catch { return null; }
}
