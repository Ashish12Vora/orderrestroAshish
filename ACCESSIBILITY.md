# Accessibility statement

Last updated 1 December 2026. Also published as a live page at `/docs/accessibility` on any running deployment.

## Our target

Nodedr OrderRestro targets **WCAG 2.1 Level AA** across the marketing site and the product application (POS, dashboard, kitchen display, settings). This is the standard referenced by India's Rights of Persons with Disabilities Act, 2016 and its associated accessibility rules, and is the de facto baseline for software sold or deployed in India today.

This statement is a good-faith, current snapshot — not a certification. We have not engaged a third-party auditor or obtained formal WCAG-AA certification for this product.

## What we actually do

- Semantic HTML and landmark regions (`header`/`main`/`nav`) throughout, not div soup with click handlers standing in for real interactive elements.
- Keyboard navigation for every interactive control, including the mobile navigation menu, tab panels, and form flows — nothing is mouse-only.
- Visible focus indicators (focus-visible rings) on all interactive elements, not suppressed via `outline: none`.
- Color contrast checked against the design system's own light and dark token pairs (see [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md)) for text-on-background combinations used in primary UI.
- All animation respects `prefers-reduced-motion` — page transitions, scroll reveals, and counters resolve instantly instead of animating when the OS setting requests it.
- Alt text on informative images; decorative graphics are marked `aria-hidden` so screen readers don't announce them.
- Forms (login, signup, checkout) associate every input with a visible label and surface validation errors as text, not color alone.

## How we test

We run a small set of automated accessibility assertions in the web unit suite (e.g. `lib/kds-announcements.test.ts` checks the announcement text and deduplication). Development-time axe-core tooling is used ad hoc where available; it is **not** yet wired into CI, so do not read this as an automated audit gate. We also review keyboard-only and screen-reader navigation manually for new or substantially changed screens before shipping them.

We have not yet performed a full manual audit with users who rely on assistive technology day-to-day. That is the single biggest gap between an automated-clean audit and genuine accessibility, and we are not going to claim otherwise. See issue #194 for the ongoing Kitchen Display and core-ordering audit.

### Manual test script (to run before claiming a screen is done)

- **Kitchen Display** — with NVDA + Chrome/Edge (Windows), JAWS + Chrome, VoiceOver + Safari (macOS), and TalkBack + Chrome (Android): confirm a new ticket produces exactly one polite announcement naming the ticket, table and item count; advancing a ticket announces the new status once; a pending online order produces one assertive announcement; keyboard focus stays on a control after Accept/Mark ready/Serve; urgency and priority are conveyed in words, not only colour.
- **POS** — add/remove a line and confirm one polite announcement on desktop; scan a paused item and confirm an error is announced; Enter/Space inside the modifier dialog confirms the dialog and never adds a scanned item.
- **Guest ordering / kiosk** — place an order and confirm the confirmation announces the order number and takes focus; a failed submit announces `role="alert"`; every Add button names the item; each kiosk step moves focus to the new screen heading.

Record the exact browser/screen-reader/version combinations and the result for each. Participation from assistive-technology users in representative restaurant workflows has not yet been obtained; document it when it is.

## Known gaps

- **Kitchen Display live regions were added in December 2026 but have not yet been validated with real screen readers under live kitchen traffic.** Wording, timing and non-duplication still need the manual script above with actual assistive-technology users (issue #194).
- Focus restoration after KDS status transitions is implemented programmatically but has not been validated in a busy multi-terminal kitchen.
- A full manual audit with assistive-technology users (take order → send to kitchen → advance ticket → pay → guest order) has not been performed; participation is not yet obtained (issue #194).
- No published VPAT (Voluntary Product Accessibility Template) yet.
- Third-party components (browser print dialogs, OS file pickers) inherit their accessibility from the host OS/browser, outside our control.

## Reporting a problem

If you encounter an accessibility barrier anywhere in this product, please [open an issue on GitHub](https://github.com/Raktim94/orderrestro/issues) with as much detail as you can (page, assistive technology used, what you expected vs. what happened). This is an open-source project — accessibility fixes are treated as real bugs, not feature requests.
