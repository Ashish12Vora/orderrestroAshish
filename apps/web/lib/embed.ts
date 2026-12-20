/**
 * Origins allowed to put the public ordering page (/order/<table token>) in an
 * <iframe>. Comes from the EMBED_ALLOWED_ORIGINS env var (comma separated). Only
 * exact http(s) origins are accepted: no wildcards, paths, credentials or other
 * schemes, so one typo cannot open the page to every site. Everything else in the
 * app (staff screens, kiosk, billing) stays unframeable.
 */
export function parseEmbedOrigins(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const value = part.trim();
    if (!value || value.includes("*")) continue;
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) continue;
      if (url.username || url.password) continue;
      if (url.origin !== value.replace(/\/$/, "")) continue;
      if (!out.includes(url.origin)) out.push(url.origin);
    } catch { /* not a URL: ignored */ }
  }
  return out;
}

export function frameAncestors(origins: string[]): string {
  return `frame-ancestors 'self'${origins.map((o) => ` ${o}`).join("")}`;
}
