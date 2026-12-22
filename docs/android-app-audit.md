# Android app audit

Date: 2026-12-22. Code: `master` at 4c3ff8c4 (app 1.54.0). Tracking issue: #560. Prompt used:
[android-app-audit-prompt.md](android-app-audit-prompt.md).

## How it was checked

- Read the Java plugins, the connect screen, the phone POS and its libraries, and the Windows launcher parts that
  matter for pairing.
- Ran the phone POS in headless Chrome at 360x740, landscape and tablet sizes, with invented demo data.
- **Not done:** no real Android phone, emulator, Bluetooth printer, Windows PC or iPhone. Connected mode was read
  in code, not run. TalkBack and on-screen keyboards were not tried.

## Verdict

The base is sound: it sells with no server, saves the cart as you go, keeps sales through an interrupted checkout,
syncs each sale once, has staff PINs, bookings, books and automatic backup, and the basic phone layout is clean
with no sideways scrolling.

It is not yet the best for its users for four reasons:

1. **It fails outside English and ASCII.** Thermal bills print `?????` for many dish names and the phone screens are English.
2. **Phone-only mode is not a complete business tool.** No address or tax number on bills, no tax-on-top, and a fragile restore.
3. **The server, Windows app and phone do not feel like one product.** The pairing QR fails from the Windows app, a WiFi drop stops connected ordering, and push does not reach self-hosted users.
4. **It is a phone screen everywhere.** No tablet layout, and it slows down as sales pile up.

## Screens

![Sell, cart and payment](screenshots/android-audit/sell-cart-pay.png)
![Connect, tables and sales](screenshots/android-audit/connect-tables-sales.png)
![Tablet and landscape](screenshots/android-audit/tablet-landscape.png)

## Findings

### 1. Fix first: money, data or blocked work

#### #542 Android: thermal bills and KOTs print non-English dish names as "?????"

How checked: reproduced.

**Problem**

A restaurant with Hindi, Bengali, Arabic, Chinese etc. dish names gets unreadable bills and kitchen tickets on a Bluetooth printer. Accented Latin letters are lost too.

**Evidence**

`mobile/www/pos/lib/receipt.js`, `Writer.ascii()` turns every character outside ASCII 32-126 into `?`. Running `escposReceipt` with sample data printed `1 x ???? ??????` for `पनीर टिक्का`, `Cr?me br?l?e` for `Crème brûlée`, and `Caf? S?o Jos?` for the restaurant name. PDF printing uses HTML and is not affected by this code.

**Done when**

Names print correctly on thermal printers (for example by sending non-ASCII lines as a raster image, or by code-page selection), with a test for Devanagari, Arabic and accented Latin.

#### #552 Windows app: Settings > Mobile app shows a QR code that phones cannot use (localhost)

How checked: read in code; firewall not tested.

**Problem**

An owner who installs the Windows app cannot pair a phone by scanning. The QR holds `http://localhost:1995`, and the card only says to open Settings from the computer's network address, without saying what that address is.

**Evidence**

`windows/msix/Launcher/MainForm.cs` sets `ServerUrl = http://localhost:1995`; `apps/web/components/settings/mobile-app-card.tsx` encodes `window.location.origin`. No code in the launcher looks up or shows the LAN address, and no step adds a Windows firewall rule (whether Windows blocks phones by default was not tested).

**Done when**

The QR and address shown in the Windows app are the PC's LAN address, the app says whether phones can reach it, and the firewall is handled or explained.

#### #543 Phone-only mode: no way to set address, phone, tax number, paper width or tax-exclusive pricing

How checked: read in code.

**Problem**

A phone-only restaurant cannot put its address, phone or GSTIN/VAT number on a bill, is fixed at 58 mm / 32 columns even with an 80 mm printer, and cannot price with tax added on top.

**Evidence**

`mobile/www/pos/lib/local.js` creates the branch with `address: null, phone: null, gstNumber: null, taxMode: 'INCLUSIVE', printerPaperWidthMm: 58, printerColumns: 32`. Shop settings (`saveLocalRegion`) only edits country, currency, time zone and UPI id. The receipt code already prints these fields when present.

**Done when**

Shop settings can edit all of these and they show on thermal and PDF bills.

#### #544 Phone-only backup cannot be restored on a new phone unless the shop name is typed exactly the same

How checked: read in code.

**Problem**

After losing or replacing a phone, the owner must first create a new account, then find Sales > Books & backup > Restore. If the new restaurant name differs by even one character, the restore is refused. The setup screen does not offer restore at all.

**Evidence**

`restoreSheet` in `mobile/www/pos/pos.js` refuses when `b.snapshot.branch.name !== S.snap.branch.name`; in phone-only accounts the branch name is whatever was typed as the restaurant name. Read from code, not reproduced by a full restore. "Forgot my password" erases the phone without offering to save a backup first.

**Done when**

"Restore from a backup" is offered on the setup screen and works on a fresh phone without re-typing the name; the erase flow offers a backup first.

#### #546 Sales tab freezes as the phone collects sales (4 s at 5,000 bills, 17 s at 20,000)

How checked: reproduced (browser).

**Problem**

The Sales tab renders every sale ever taken, so a busy restaurant gets slower every week.

**Evidence**

Measured in headless Chrome with CPU slowed 4x (an approximation of a budget phone): 500 sales 0.5 s, 5,000 sales 4.2 s, 20,000 sales 17 s. `viewSales` loads all sales, orders, refunds and expenses and puts one row per sale in the DOM. `heartbeat` in `lib/sync.js` also loads all sales twice per sync.

**Done when**

The list is paged or virtualised (today first), queries use the `soldAt`/`status` indexes, and the tab opens in under 1 s with 20,000 sales.

#### #556 Push notifications do not work for self-hosted restaurants using the Play Store app

How checked: read in code and docs.

**Problem**

The server sends push only with a Firebase service account for the Firebase project built into the app. A restaurant owner does not have that key, so new-order and low-stock alerts do not arrive when the app is closed.

**Evidence**

`PushService` is off unless `FCM_SERVICE_ACCOUNT_JSON` / `_FILE` is set; `mobile/README.md` names the project `orderrestro-c0a12`. `docs/MOBILE-APP-PLAN.md` recommends a shared relay; none was found in the backend. From code and docs, not tested on a device. Do not fix this by sharing the service account key.

**Done when**

Either a relay works for every install, or the docs and app say plainly that push needs a self-built app and the app shows push status.

#### #554 Connected app cannot take a new order when the server is unreachable

How checked: read in code and docs.

**Problem**

In connected mode a WiFi drop or a restart of the restaurant PC stops order taking. The phone POS can sell offline, but it is a separate mode with its own sign-in that has to be set up beforehand.

**Evidence**

`docs/MOBILE-FAILURE-MODES.md` and `apps/web/lib/outbox.ts`: only kitchen/delivery status changes are queued; money and new orders are not. Related: #197, #227.

**Done when**

A signed-in waiter can keep taking orders through an outage without switching modes, and they sync once each.

### 2. Bugs and daily friction

#### #545 Pay later rejects phone numbers shorter than 10 digits

How checked: read in code.

**Problem**

Credit sales are impossible for customers whose numbers have 8 or 9 digits (for example Singapore, Spain, Portugal).

**Evidence**

`mobile/www/pos/pos.js`: `const phoneOk = (v) => String(v || '').replace(/\D/g, '').length >= 10;`

**Done when**

The check accepts the valid lengths of the restaurant's country (or a sensible minimum such as 6), with a test.

#### #547 Sell screen: category bar jumps back to the start, and the search box is rebuilt on every key press

How checked: reproduced (browser); keyboard effect not tested.

**Problem**

With many categories, choosing a far one scrolls the bar back to "All". Rebuilding the search field while typing is also likely to break composing keyboards (Hindi, Japanese, Chinese); that part is not tested on a device.

**Evidence**

In the browser run the category bar scroll position went from 1253 to 0 after tapping the last category, and the `#q` input element was replaced after one keystroke. `viewSell()` rewrites the whole view on both actions.

**Done when**

Scroll position is kept and typing only updates the dish grid.

#### #548 Kitchen tickets on the phone: a failed KOT cannot be reprinted once the order is paid

How checked: read in code.

**Problem**

If a kitchen ticket fails to print and the bill is then settled, there is no screen left to find or reprint it. The README still says a Kitchen screen keeps the ticket for retry.

**Evidence**

`reprintLastKot` only works for the open order (`S.orderId`). The local Kitchen screen was removed in 1.25.0 (`mobile/store/listing.md`), and `mobile/README.md` still describes it. After "Send to kitchen" the tab bar shows no kitchen view.

**Done when**

A list of today's tickets (with print status and reprint) is reachable from Sales or Tables, and the README matches the app.

#### #550 Accessibility: TalkBack, dialog focus, colour-only veg mark and small targets

How checked: read in code, sizes measured.

**Problem**

Screen-reader and low-vision users will struggle.

1. `<div id="app" aria-live="polite">` makes the whole app a live region, so re-renders can be announced in full.
2. Sheets have `role="dialog"` but no accessible name and focus is not moved into or back from them.
3. Veg and non-veg are the same hollow square, different only in green or red.
4. Cart − / + buttons are 40 px; some links are 18-22 px high.

**Evidence**

`pos/index.html`, `openSheet` in `pos.js`, `.veg` / `.veg.nv` / `.qty button` in `pos.css`; sizes measured in the browser run. Not tested with TalkBack.

**Done when**

Only status messages are live; dialogs are labelled and manage focus; veg/non-veg differ by shape and have a text label; targets are at least 44-48 px.

### 3. Integration with the server and Windows app

#### #553 Pairing needs typing: one address per QR and no discovery of the server on WiFi

How checked: read in code.

**Problem**

Staff must type an IP address when the QR is unavailable, the QR fills only the local or the online field, and a changed router IP breaks every phone.

**Evidence**

The QR value is only the current origin; `connect.js` puts it in one of the two fields. No mDNS/NSD discovery exists in the Android app or server.

**Done when**

The server advertises itself on the LAN, the app lists found servers, and one QR carries both addresses.

#### #555 Tables, open orders and kitchen tickets are not shared with the server or other phones in phone POS mode

How checked: read in code.

**Problem**

Two waiters using the phone POS cannot see each other's open tables, and the Windows kitchen screen does not receive their tickets until payment.

**Evidence**

Stated on the Tables screen ("Other devices do not see these open orders until a sale is paid and synced"); `lib/sync.js` sends sales, events and bookings, not open orders or KOTs.

**Done when**

When the server is reachable, open tables and KOTs sync both ways, with a clear conflict rule.

### 4. What is needed to be the best

#### #549 No tablet or landscape layout

How checked: reproduced (browser).

**Problem**

Restaurants often use a 10-inch tablet as the counter. It gets a stretched phone screen: no side cart. In landscape on a phone the header, setup card, search and categories fill the screen and dish names are barely visible.

**Evidence**

![tablet and landscape](screenshots/android-audit/tablet-landscape.png)

`pos.css` has one breakpoint (640 px: two dish columns become three).

**Done when**

From about 840 px wide the cart is a permanent side panel and dish columns grow with width; in short landscape the header area collapses.

#### #551 Phone POS and connect screen are English only (except account setup and dish matching)

How checked: read in code.

**Problem**

The web app and website support many languages, but a cashier selling on the phone sees English.

**Evidence**

`mobile/README.md` says other offline screens contain English text; `www/index.html`, `connect.js` and most of `pos.js` hard-code English.

**Done when**

All phone POS, connect and offline screens use the translation catalogue, at least for the languages the web app ships.

#### #557 Printing from the phone: add Wi-Fi/LAN printers, USB and cash-drawer kick

How checked: read in code.

**Problem**

Many restaurants have a network or USB thermal printer and a cash drawer. The phone can only use Bluetooth Classic.

**Evidence**

`NativePrinterPlugin.java` only opens an RFCOMM (SPP) socket; no drawer command is in `receipt.js`. The server already prints to port 9100, but the phone POS cannot without a server.

**Done when**

The phone can print to an IP printer and open the drawer on a cash sale; USB is evaluated.

#### #558 Menu on the phone: dish photos, favourites and fast ordering

How checked: read in code.

**Problem**

The sell screen is a text grid sorted the same way for everyone. Photos and a favourites / most-sold row make busy-hour selling faster.

**Evidence**

![sell and payment](screenshots/android-audit/sell-cart-pay.png)

The phone POS has no image field (`pos.js`, `lib/local.js`, and the snapshot in `standalone.service.ts`).

**Done when**

Optional photos (cached for offline), a favourites or most-sold row, and a setting to turn photos off.

#### #559 Cart and tables: flat discount, move or merge table, split bill by item

How checked: read in code.

**Problem**

Common counter tasks are missing on the phone.

**Evidence**

The cart offers only "Discount %" although `computeBill` already supports `discountFlat`. No action moves or merges a table. Payment can be split by amount, not by item or guest.

**Done when**

All three are available, with manager approval where discounts already need it.

## Still to check on real hardware

- Pairing a phone to the Windows app over WiFi, including the Windows firewall.
- Bluetooth printing on 58 mm and 80 mm printers.
- On-screen keyboards in Hindi, Japanese and Chinese in the search box.
- TalkBack, large system font, Android back gesture.
- Battery use and background behaviour; push delivery.
- See also #227 and #197.

## Ideas not filed yet

Biometric unlock and secure token storage (planned in `MOBILE-APP-PLAN.md`, not built), customer display from the
phone, and a home-screen shortcut for "New sale".
