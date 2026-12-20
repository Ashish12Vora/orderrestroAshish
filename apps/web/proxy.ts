import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildCsp, scriptSrc } from "./lib/csp";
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
  // Opt-in embedding: only when the operator lists sites in EMBED_ALLOWED_ORIGINS may the public
  // table-ordering page be framed, so only there does frame-ancestors list them.
  const embedOrigins = parseEmbedOrigins(process.env.EMBED_ALLOWED_ORIGINS);
  const embedding = embedOrigins.length > 0 && request.nextUrl.pathname.startsWith("/order/");
  // The policy is enforced by default. CSP_REPORT_ONLY=true is the one-line way back to observing
  // violations without blocking (see docs/WEB-CSP.md); the nonce and /csp-report collection stay on.
  const reportOnly = process.env.CSP_REPORT_ONLY === "true";
  if (reportOnly) {
    response.headers.set("Content-Security-Policy-Report-Only", csp);
    // Even in report-only mode the embeddable page needs an enforced frame-ancestors plus the same
    // nonce'd script-src (Next derives the page's script nonce from a response CSP header).
    if (embedding) {
      response.headers.set(
        "Content-Security-Policy",
        `${frameAncestors(embedOrigins)}; ${scriptSrc(nonce, process.env.NODE_ENV !== "production")}`,
      );
    }
  } else {
    response.headers.set(
      "Content-Security-Policy",
      embedding ? buildCsp({ nonce, development: process.env.NODE_ENV !== "production", socketUrl: process.env.NEXT_PUBLIC_WS_URL, embedOrigins }) : csp,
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
