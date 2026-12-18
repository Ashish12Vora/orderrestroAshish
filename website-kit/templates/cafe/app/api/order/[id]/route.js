import { hasOrderAccess, orderingConfigured, orderrestro } from '../../../lib/orderrestro.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const { id } = await params;
  if (!orderingConfigured() || !/^[A-Za-z0-9]{8,64}$/.test(id) || !hasOrderAccess(request, id)) return new Response(null, { status: 404 });
  try {
    const o = await orderrestro(`/orders/${encodeURIComponent(id)}`);
    return Response.json({ orderNumber: o.orderNumber, status: o.status, acceptance: o.acceptance, total: o.totals?.total ?? null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ message: 'Status unavailable' }, { status: 502 });
  }
}
