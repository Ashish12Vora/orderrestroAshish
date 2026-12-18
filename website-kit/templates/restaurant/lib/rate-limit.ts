/**
 * Per-visitor sliding-window rate limit for the public order/reservation
 * routes. Keyed by client IP (first forwarded hop); requests without a
 * forwarding header share the "unknown" bucket, which degrades to the old
 * global behaviour locally instead of letting direct hits through unlimited.
 */
const WINDOW_MS = 60_000;
const LIMIT = 20;

const hits = new Map<string, number[]>();

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** True when this visitor is over the limit (and records the hit when allowed). */
export function rateLimited(request: Request): boolean {
  const key = clientIp(request);
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const stamps = hits.get(key) ?? [];
  while (stamps.length && stamps[0] < cutoff) stamps.shift();
  if (stamps.length >= LIMIT) {
    hits.set(key, stamps);
    return true;
  }
  stamps.push(now);
  hits.set(key, stamps);
  // Opportunistic sweep so idle visitor buckets do not accumulate forever.
  if (hits.size > 500) {
    for (const [k, v] of hits) {
      if (!v.length || v[v.length - 1] < cutoff) hits.delete(k);
    }
  }
  return false;
}
