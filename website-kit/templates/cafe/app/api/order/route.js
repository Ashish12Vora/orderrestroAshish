import { NextResponse } from 'next/server';
import { OrderrestroError, orderCookie, orderingConfigured, orderrestro } from '../../lib/orderrestro.mjs';
import { rateLimited } from '../../lib/rate-limit.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const reply = (status, message) => NextResponse.json({ message }, { status, headers: { 'Cache-Control': 'no-store' } });
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(request) {
  if (!orderingConfigured()) return reply(503, 'Online ordering is not available right now. Please call us.');
  const origin = request.headers.get('origin');
  const siteOrigin = new URL(process.env.SITE_URL || request.url).origin;
  if (!origin || (origin !== siteOrigin && origin !== new URL(request.url).origin)) return reply(403, 'Please order from this website.');
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply(400, 'Please check your order.');
  const text = await request.text();
  if (text.length > 8_000) return reply(413, 'That order is too large.');
  let body;
  try { body = JSON.parse(text); } catch { return reply(400, 'Please check your order.'); }

  // Lengths are validated, not silently truncated: an over-long field is a
  // client error the visitor should fix, not a mangled order.
  const key = clean(body?.idempotencyKey, 64);
  const name = typeof body?.customerName === 'string' ? body.customerName.trim() : '';
  const phone = typeof body?.customerPhone === 'string' ? body.customerPhone.trim() : '';
  const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';
  const items = Array.isArray(body?.items) ? body.items.slice(0, 50) : [];
  if (name.length > 80 || phone.length > 20 || notes.length > 300) return reply(400, 'Please keep your name, mobile number and note shorter.');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(key) || !name || !/^\+?[0-9 ()-]{6,20}$/.test(phone) || !items.length
    || !items.every((i) => typeof i?.menuItemId === 'string' && i.menuItemId.length < 64 && Number.isInteger(i.quantity) && i.quantity >= 1 && i.quantity <= 20
      && (i.modifierIds === undefined || (Array.isArray(i.modifierIds) && i.modifierIds.length <= 50 && i.modifierIds.every((m) => typeof m === 'string' && m.length >= 1 && m.length < 64))))) {
    return reply(400, 'Please add your name, a valid mobile number and at least one item.');
  }
  // Per-visitor limit: one busy client must not block ordering for everyone else.
  if (rateLimited(request)) return reply(429, 'Please wait a minute and try again.');

  try {
    // No prices are sent: OrderRestro prices the order from its own menu.
    const placed = await orderrestro('/orders', {
      method: 'POST', idempotencyKey: key,
      body: JSON.stringify({ type: 'TAKEAWAY', customerName: name, customerPhone: phone, ...(notes ? { notes } : {}), items: items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity, ...(i.modifierIds?.length ? { modifierIds: i.modifierIds } : {}) })) }),
    });
    const res = NextResponse.json({ id: placed.id, orderNumber: placed.orderNumber, total: placed.totals?.total ?? null }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    res.cookies.set(orderCookie(placed.id));
    return res;
  } catch (e) {
    if (e instanceof OrderrestroError && e.status === 409) return reply(409, 'One of the items just became unavailable. Please reload the menu and try again.');
    if (e instanceof OrderrestroError && e.status === 400) return reply(400, 'Please check your order.');
    console.error('Online order failed', e instanceof OrderrestroError ? e.status : 'network');
    return reply(502, 'We could not place your order. Please try again or call the cafe.');
  }
}
