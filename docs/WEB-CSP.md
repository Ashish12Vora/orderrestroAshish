# Web Content Security Policy rollout

The web server sends `Content-Security-Policy-Report-Only`. **It observes violations;
it does not block scripts or provide enforced CSP protection yet.** This is intentional
for existing restaurant installs, including plain HTTP on a LAN. Do not change the
header to enforcement solely because the build or login page passes.

This completes the nonce/reporting integration introduced in #223 and follows the
acceptance criteria in #196. The backend's helmet policy remains separate.

## Nonces and rendering

`apps/web/proxy.ts` creates a cryptographically random 128-bit nonce for each request.
It replaces incoming CSP/nonce headers, forwards the policy to Next.js, and sends the
same policy on the response. Next reads the request CSP for its framework scripts.
The root layout reads `x-csp-nonce` and passes it to `ThemeProvider` for its own inline
initializer. The HTML hydration-warning suppression is limited to the root element
that next-themes updates.

Reading request headers makes pages under the root layout dynamically rendered.
Their HTML cannot use static prerendering, ISR or a shared/CDN HTML cache. This costs
server rendering per page request and is a deliberate tradeoff for request nonces.
Responses carry `Cache-Control: private, no-store`; reverse proxies must respect it
and forward the policy with the document unchanged. Hashed `/_next/static` assets
remain immutable and cacheable. Do not cache HTML and then attach a fresh nonce header.
The kiosk's private service-worker offline fallback preserves a whole previously
received response, including its matching policy; it must not synthesize a new nonce
or be treated as a shared HTML cache. Online navigation still fetches a new response.

Zod runs in its supported `jitless` mode in the browser, initialized by
`instrumentation-client.ts` before application startup. This avoids the optional
`new Function` capability probe/JIT and uses the same validation rules without
loosening production `script-src` with `unsafe-eval`. Backend validation is unchanged.

## Compatibility choices

- `script-src` trusts the request nonce and `strict-dynamic`. No production
  `unsafe-inline` or `unsafe-eval` script allowance is added. Development alone
  permits `unsafe-eval` for Next's debugging tools.
- Inline **styles** remain allowed for the existing component/style system.
- `frame-ancestors 'self'` preserves same-origin simulator frames and matches the
  existing `X-Frame-Options: SAMEORIGIN`. It does not permit other sites to frame the app.
- `frame-src` allows same-origin frames and the exact `https://www.youtube.com`
  origin for the documentation walkthrough. This must be consistent across entry
  pages: Next's client-side links retain the original document policy when entering
  `/docs`, so allowing YouTube only on direct requests to `/docs` is insufficient.
- `worker-src 'self'` preserves the kiosk service worker. Its script, API/socket
  endpoints, report receiver and static assets do not receive document nonces.
- Payslips print from the opener's load callback instead of an inline script in
  the generated document. This preserves printing when a blank popup inherits CSP.
  Receipt/KOT backend pages remain behind the existing same-origin API proxy.
- Same-origin API/Socket.IO traffic remains allowed. The existing `ws:`/`wss:`
  scheme allowance is retained during observation for gateway/local-device compatibility.
  A configured `NEXT_PUBLIC_WS_URL` contributes only its HTTP(S) origin for Socket.IO
  polling; credentials, paths and query parameters are never copied into the policy.
  Narrowing websocket origins requires testing the deployed gateways and print bridges.
- `object-src 'none'` disables legacy plugin embeds. Images retain `data:`/`blob:`
  support. Additional externally hosted media must be assessed from actual reports;
  do not add unrestricted origins just to silence warnings.
- No `upgrade-insecure-requests` is added. The policy works with plain HTTP LAN
  installs and does not introduce a requirement for a public IP or TLS certificate.

## Violation collection and privacy

Browsers POST legacy CSP reports to the same-origin `/csp-report` web route using
`report-uri`. This compatibility mechanism is intentionally retained for HTTP LAN
installs; modern `report-to` endpoints require secure transport and must not silently
replace reporting on HTTP. The route accepts `application/csp-report` only.

The receiver limits each streamed body to **16 KiB**, including requests without a
Content-Length, allows **5 seconds** to read it, and limits requests to **60 per minute
per web process**. It holds no per-visitor/IP map and no database records. Accepted
reports return 204; malformed, oversized, unsupported and over-budget requests return
400, 413, 415 and 429 respectively. These limits make collection best effort, not a
complete audit trail; multiple web processes have independent budgets.

Only these fields reach web-server logs:

```text
[CSP report] {"directive":"script-src-elem","disposition":"report","resource":"inline"}
```

Directives and dispositions are allowlisted. Resource values are categories such as
`inline`, `eval`, `url` or `other`, never the supplied URL. Document/source/referrer URLs,
QR tokens, customer names, script samples, original policies/nonces, cookies, IPs and
user agents are not logged by this receiver. Reports are unauthenticated and can be
forged: use them as diagnostics, never as proof that a particular user attacked the
system. Avoid configuring a reverse proxy to log these request bodies.

For Docker, inspect `docker compose logs web` for `[CSP report]`. Other deployments use
their web-process stdout logs. For a specific page, use the browser's Console/Network
panels locally; do not paste raw reports containing customer URLs into public issues.

## Regression checks

Run the policy/receiver tests:

```sh
node --test --no-warnings apps/web/lib/csp.test.ts apps/web/lib/csp-reports.test.ts
```

The CI **Build** job runs `apps/web/e2e/csp-nonce.mjs` against the production standalone
server, through a local HTTP reverse proxy. It installs a pinned test-only
`playwright-core` in the runner's temporary directory and uses the runner's Chrome.
No browser testing dependency is shipped with the application. To run the same script
locally after a web build and production server startup:

```sh
STAFF_URL=http://localhost:3055 CHROME=/path/to/chrome NODE_PATH=/path/to/node_modules \
  node apps/web/e2e/csp-nonce.mjs
```

The test checks nonce/header correspondence on staff, QR, kiosk, customer-display and
documentation responses, nonce renewal and incoming-header replacement, non-cacheable
HTML and immutable build assets. It opens functioning screens with synthetic API data
and checks interactions, theme initialization, client navigation, same-origin frames,
the documentation iframe, a real local websocket and browser-generated printing.
It also checks actual browser report delivery to the receiver.

Both report-only and **test-proxy-only enforcement** are exercised. A non-nonced inline
probe must be reported in both modes and blocked only in enforcement. No production
enforcement switch is introduced. API fixtures do not validate backend business rules,
the Socket.IO protocol, payment settlement or physical printers. The YouTube frame is a
network fixture; this checks the permitted origin, not the external video service.

### Browser console before and after

The [PR #240 description](https://github.com/Raktim94/orderrestro/pull/240) contains
Chrome DevTools captures comparing production builds of master `65de467` and
the fix at `773ae45`. Both use **report-only**, the same Chrome version, English,
dark mode, a 720 × 900 page viewport and synthetic setup-status data. DevTools is
attached before loading `/login`; its console has no text filter. Entering a
one-character password exercises client validation without submitting credentials.
No enforcement header or deliberate inline probe is used for this comparison.

In this reproduction, the earlier build emitted **26 CSP violations**: 24
`script-src-elem` events and two `script-src` eval events. The fixed build emitted
**zero**. These counts describe this page load and validation attempt, not every
possible application flow. Report-only allows the page to run in both versions.
The red password message is expected form validation, not a runtime failure.

To check a configured test installation manually, open DevTools before navigating
to `/login`, keep all default console levels visible, enter a valid-format test
email and a one-character password, and select **Sign in**. Confirm the validation
message appears without CSP reports. Use a fresh page load when comparing builds;
old reports in a preserved console are not evidence of a new violation.

## Promotion and rollback

Before considering enforcement:

1. Observe sanitized reports on representative installations and identify legitimate
   violations locally. Keep a record of each necessary source and its purpose.
2. Keep production browser tests green. Exercise actual staff/QR/kiosk/display flows,
   kiosk offline/reconnect, receipt/KOT/holerite printing, configured gateways,
   payment-provider redirects and media, and the deployed HTTPS/reverse-proxy stack.
3. Measure the rendering impact on the smallest supported restaurant server. Confirm
   that no proxy/CDN caches nonced HTML or rewrites only one half of the nonce pair.
4. Review the style and websocket compatibility allowances and obtain maintainer
   approval for a separate enforcement rollout. Test a small deployment first.

If an enforcement trial blocks a legitimate flow, restore the **response** header to
`Content-Security-Policy-Report-Only`, retaining the request nonce and collection.
Do not solve the incident by adding broad unsafe script allowances. Investigate the
specific violation, add a regression, then reassess the policy.
