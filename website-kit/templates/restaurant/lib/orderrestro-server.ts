import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Server-only client for the restaurant's OrderRestro. The API key lives in the
 * server environment (ORDERRESTRO_API_KEY, no NEXT_PUBLIC_ prefix) and never
 * reaches the browser. Browser code calls this site's own /api/* routes.
 *
 * Env: ORDERRESTRO_URL, ORDERRESTRO_API_KEY, ORDERRESTRO_LOCATION_ID, ORDER_COOKIE_SECRET
 */
const root = () => (process.env.ORDERRESTRO_URL ?? "").replace(/\/$/, "");
export const locationId = () => process.env.ORDERRESTRO_LOCATION_ID ?? "";

export const orderingConfigured = () =>
  Boolean(root() && process.env.ORDERRESTRO_API_KEY && locationId() && process.env.ORDER_COOKIE_SECRET);

export class OrderrestroError extends Error {
  constructor(
    public status: number,
    public detail: string,
  ) {
    super(`OrderRestro ${status}`); // never put customer data in the message
  }
}

export async function orderrestro<T>(
  path: string,
  init: RequestInit & { idempotencyKey?: string; timeoutMs?: number } = {},
): Promise<T> {
  const { idempotencyKey, timeoutMs = 10_000, ...rest } = init;
  const res = await fetch(`${root()}/api/v1/integrations/locations/${locationId()}${path}`, {
    ...rest,
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: `Bearer ${process.env.ORDERRESTRO_API_KEY}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
  });
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { message?: string | string[] };
      detail = Array.isArray(body.message) ? body.message.join("; ") : (body.message ?? "");
    } catch {
      /* non-JSON error body */
    }
    throw new OrderrestroError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

/* A visitor may read an order's status only if this site placed it for them: an HMAC-signed, HttpOnly cookie.
   A `Secure` cookie is silently dropped by browsers on plain `http://` origins, including the default LAN
   setup this template ships with (Docker over HTTP). Default to false; opt in with COOKIE_SECURE=true once
   the site is actually served over HTTPS. */
const sign = (id: string) => {
  const secret = process.env.ORDER_COOKIE_SECRET;
  if (!secret) throw new Error("ORDER_COOKIE_SECRET is not set");
  return createHmac("sha256", secret).update(id).digest("base64url");
};

export const orderCookie = (id: string) => ({
  name: `ord_${id}`,
  value: sign(id),
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === "true",
  sameSite: "lax" as const,
  path: "/api/order",
  maxAge: 60 * 60 * 24,
});

export function hasOrderAccess(request: Request, id: string): boolean {
  const jar = request.headers.get("cookie") ?? "";
  const got = jar.split(/;\s*/).find((c) => c.startsWith(`ord_${id}=`))?.slice(`ord_${id}=`.length) ?? "";
  const want = sign(id);
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
