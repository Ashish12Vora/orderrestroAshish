import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildCsp } from "./lib/csp";
import { frameAncestors, parseEmbedOrigins } from "./lib/embed";

// Generate a cryptographically secure random nonce per request. Next.js reads
// the nonce from the REQUEST's Content-Security-Policy header during rendering.
// The root layout reads x-csp-nonce to opt into rendering per request and to
// pass that same nonce to the theme initializer.
function generateNonce(): string {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Buffer.from(array).toString("base64");
}

export function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const csp = buildCsp({
    nonce,
    development: process.env.NODE_ENV !== "production",
    socketUrl: process.env.NEXT_PUBLIC_WS_URL,
  });

  // Pass the nonce to Next.js on the REQUEST so Next.js can inject it into its
  // own scripts automatically. Replace any incoming CSP/nonce values: a client
  // must never choose the nonce trusted by the rendered document.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", csp);
  requestHeaders.set("x-csp-nonce", nonce);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  // Report-Only on the response: violations are reported, not enforced.
  response.headers.set("Content-Security-Policy-Report-Only", csp);
  // The public table-ordering page may be framed by the origins the operator listed in
  // EMBED_ALLOWED_ORIGINS (default: none). Enforced here rather than report-only; next.config
  // leaves X-Frame-Options off this one path so this header is the single rule for it.
  if (request.nextUrl.pathname.startsWith("/order/")) {
    response.headers.set(
      "Content-Security-Policy",
      frameAncestors(parseEmbedOrigins(process.env.EMBED_ALLOWED_ORIGINS)),
    );
  }
  // A cached HTML document would reuse a nonce or mismatch a fresh header.
  // Build assets remain immutable/cacheable because the matcher excludes them.
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  // Apply to all routes except static assets and API routes (the API is a
  // proxy; the backend sets its own security headers).
  matcher: [
    "/((?!api(?:/|$)|csp-report(?:/|$)|socket\\.io(?:/|$)|kiosk/sw\\.js$|_next/|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|woff2?|webp|mp4|webm|json|txt|xml)$).*)",
  ],
};
