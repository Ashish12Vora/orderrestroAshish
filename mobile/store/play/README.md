# Next Play listing (prepared, not published)

Written for **app 1.54.0 or later**. Apply it together with the production release that carries it, not before.

## Before anything: the live listing is ahead of the live app
The live description lists "Nearby phones (beta)". Production is 1.43.0, which does not contain it. Either promote a
release that has it (1.54.0 is in closed testing) or remove that line now.

## Title (30)
Keep `OrderRestro: Restaurant POS`. It already names the category.

## Short description (80)
Google's listing guidance says not to use price or ranking words such as "free" or "best" here, so the current
"Free restaurant POS: ..." should go.

- A (use first): `Restaurant billing on your phone: menu, tables, KOT and bills. No server needed`
- B (offline angle): `Billing that works offline. Add your menu, take orders and print the bill.`
- C: `Turn your phone into a restaurant till: menu, tables, kitchen tickets and UPI QR`

## Full description
```
Turn your Android phone or tablet into a restaurant billing system. Add your dishes, take the order and make the bill. No server and no internet needed to start.

Good for small restaurants, cafes, food trucks, takeaway counters, bakeries and cloud kitchens.

START ON ONE PHONE
• Your menu with categories, tax, half portions and add-ons
• Dine in by table or takeaway; orders are saved as you go, held and resumed
• Cash, UPI, card or split payments, with change and a UPI QR on the bill
• Bills and kitchen tickets (KOT) on a Bluetooth thermal printer, or saved as PDF
• Refunds, expenses, day close with a cash count, and 1, 7 and 30 day reports
• Staff PINs: each bill shows who took it, and sensitive actions need a manager
• Customer on the bill, pay later and money owed
• Stock counts, barcode scanning and backups you can restore

GROW WITH YOUR OWN SERVER (optional)
Run the open-source OrderRestro server on a computer in your restaurant and connect the same app to it.
• Orders, tables and a kitchen display shared across devices
• Staff accounts, delivery riders and live order updates
• Sales taken while the server is unreachable are sent later, never twice

WHAT NEEDS WHAT
• No internet: billing, tables, kitchen tickets and reports on the phone
• Printer: a Bluetooth thermal printer for paper bills; PDF works without one
• A server: anything shared between devices
• Internet: online payments, website orders, and reaching a server from outside the restaurant

Your sales stay on your phone, or on your restaurant's server. No ads and no tracking.

Setup guide: https://orderrestro.nodedr.com/docs
```

## What's new (500), from real changes only
For 1.54.0, take the notes already on the closed-testing release. When the audit fixes (pull request 561) ship:
```
• New welcome screen: start on this phone, or connect your restaurant server
• Discounts by amount, join tables, split a bill by item
• Network printers, cash drawer, dish photos, tablet layout
• Names in any script now print on thermal printers
• Keep taking orders if your server goes offline
• Backups are locked with your password
```

## Graphics
| Order | File in `../screenshots/play-next/` | Note |
|---|---|---|
| 1 | 01-first-bill.png | alternative first shot: alt-01-start-here.png |
| 2 | 02-your-menu.png | |
| 3 | 03-tables.png | |
| 4 | 04-payment.png | demo UPI id |
| 5 | 05-offline.png | |
| 6 | 06-server.png | older server capture; retake when the web UI changes |

Feature graphic: `../feature-graphic-next-1024x500.png`. Rebuild: `node capture.cjs && node build.cjs` in `../source`.
The captures are the app's real screens with invented data, and show the screens in this branch.

## Preview video storyboard (30 s, screen recording, no price or ranking words)
| Time | Shot | Caption |
|---|---|---|
| 0-4 | Welcome screen, tap Start on this phone | Start on your phone |
| 4-9 | Add a dish | Add your menu |
| 9-15 | Tap dishes, pick a table | Take the order |
| 15-22 | Charge, UPI QR, Complete sale | Make the bill |
| 22-26 | Flight mode on, sell again | Works with no internet |
| 26-30 | Kitchen display on a second screen | Add your own server when you grow |

## Languages
Hindi (hi-IN) first, after a native speaker checks both the text and the screenshot captions. In-app coverage
outside es, fr, it and pt is still partial, so say nothing that implies a fully translated app.

## Recheck before publishing
- Every bullet against the version being released, including "No ads and no tracking".
- Data safety: the live page says data is not encrypted, because a LAN server may use http. That is accurate.
  Review whether customer names and phone numbers sent to the restaurant's own server should be declared.
- Developer name on Play is a personal name; the website names NODEDR INFOTECH. Changing it is an account decision.

## Apply in Play Console
Grow users > Store presence > Main store listing: paste the short and full description, upload graphics, **Save**.
Send for review from Publishing overview only with the matching release. To test A against B, use
Store listing experiments, one change at a time.
