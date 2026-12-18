# OrderRestro 1.53.2 (Android phone app)

Phone app only for the app stores. No database or configuration change; servers on 1.53.x keep working.

## Phone POS
- **Messages never block a tap.** The brief message ("Sale saved", "KOT saved") lets taps through to the buttons under it, which matters on short screens and with the keyboard open. The next touch anywhere now puts the message away, and that touch still reaches its button, so a message no longer has to wait out its timer.

## Web app
- The delete-thread button on the Ask page has a name for screen readers ("Delete <thread>") and appears when reached with the keyboard (#460, thanks @zubershk).

## Not verified
- Checked in a 375 px browser with real touch taps, not yet on a physical phone or an Android WebView.
