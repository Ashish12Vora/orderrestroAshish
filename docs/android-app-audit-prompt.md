# Prompt: find the holes in the OrderRestro Android app

Copy everything below the line into an AI coding agent opened in this repository.

---

You are a senior Android engineer, product designer and restaurant operations expert. Find every reason the
OrderRestro Android app is not yet the best restaurant POS app its users could have, and every place it breaks.

**Scope**
- `mobile/` (Capacitor shell, Java plugins, phone POS in `mobile/www/pos`)
- the connected mode (`apps/web` inside the app, `apps/web/components/native`, `apps/web/lib/outbox.ts`)
- integration with the server (`apps/backend`, `standalone` and `mobile` modules) and the Windows app (`windows/msix`)

**Look at it as these people**: owner setting up on day one; cashier in a rush; waiter on weak WiFi; kitchen staff;
owner with a lost phone; a restaurant outside India that does not use English; a user with TalkBack or large text.

**Check**
1. UX: taps and seconds from opening the app to a paid bill; setup dead ends; error messages; undo; recovery.
2. UI: 360 px phone, 10-inch tablet, landscape, dark mode, large fonts, touch targets, contrast, colour-only meaning.
3. Features: what a restaurant needs daily and cannot do on the phone.
4. Reliability: offline, app killed mid-payment, clock and time zone, 20,000 sales, low storage, two phones at once.
5. Integration: pairing with the Windows app, address changes, server restart, version mismatch, push, printing.
6. Data: backup and restore on a new phone, duplicates on resend, money rounding.
7. Security and privacy. **Never put an exploitable problem in a public issue, pull request or file.** Report it
   privately to the maintainer.

**Rules**
- Verify each finding: run it (headless Chrome against `mobile/www/pos`, see `mobile/test/*.chrome.cjs`; an
  emulator or real phone when available) or point to the exact code. Label each one *reproduced*, *read in code*
  or *not tested*. Never present a guess as a fact.
- Search open and closed issues first and do not file duplicates.
- One issue per problem: what the user sees, evidence, and a testable "done when".
- Rank by harm: lost money or data, then blocked work, then slow work, then polish.

**Deliver** a Markdown report, the issues, and one tracking issue that links them in priority order.
