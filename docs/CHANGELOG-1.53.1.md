# OrderRestro 1.53.1 (Android phone app)

Phone app only. No server, database or configuration change. Update the app from Play; servers on 1.52.0 keep working.

## Phone POS
- **Order again.** Open any finished sale under Sales and tap **Order again**: its dishes (portion, add-ons, kitchen notes) go into a new cart at today's menu and prices. A dish that is removed, sold out, paused or whose required choice changed is left out and named in a message; nothing is guessed. If a cart is already open you are asked to finish or hold it first.

## Screens and buttons
- **Menu first.** After the first dish is added, the "Get ready to sell" checklist shrinks to one line (tap to expand), so dishes start at the top of the Sell screen instead of below four setup cards.
- **Cart.** The kitchen-note button sits directly under each dish and is a text link, not a full row per dish, so more lines fit before scrolling. Dishes already sent to the kitchen show "on a KOT" next to the price.
- **Messages no longer cover buttons.** The brief message ("Sale saved", "Order held") now appears at the top, below the header and never blocks a tap, instead of over Print, Charge and the bottom bar.
- Print / Save PDF buttons keep their labels on one line on small phones.
- Animations are turned off when the phone's "reduce motion" setting is on.

## Not verified
- Checked in a 375 px and a 320 px browser (light and dark) and with unit tests; not yet on a physical phone. Offline sync, Nearby phone-to-phone and printing were not re-tested in this release (unchanged code).
- Android Gradle Plugin 9 and the new logo are still open (see the release notes in the repo).
