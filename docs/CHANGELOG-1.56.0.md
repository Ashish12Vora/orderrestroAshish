# OrderRestro 1.56.0

Image update + restart. Update straight from 1.55.3. Database migrations in this release are applied automatically on start.

- **Phone app 1.56.0.** Clearer first run, a first-bill step, sample dishes, discounts, table join, split by item, network printer, photos and a tablet layout. Carries on selling when the server drops, and restore on a new phone keeps the chosen file.
- **Kitchen stations.** New configuration page in Settings.
- **Printing.** Browser bills, KOTs and kiosk tickets print at the branch's 58/80 mm paper width.
- **AI.** Provider requests are time-bounded, errors come back as stable codes (translated on the Ask page), OpenAI replies parse action proposals, and the assistant no longer claims an image was analysed when vision did not run.
- **AI actions.** An approved AI action can no longer replace the branch whose access was checked, a pipeline that stops halfway reports which steps already ran, an action that names no tool is a failure instead of an empty success, OpenAI timeouts are reported like Gemini timeouts, and photos can be analysed through OpenAI when Gemini is not configured.
- **AI agents (MCP).** A compact endpoint that cuts model tokens, and a stock-tracking count in `list_low_stock`.
- **Greece.** Country-gated myDATA reporting (not certified).
- **Dependencies.** Backend and web dependency groups refreshed, and `sonner` 2. `prisma` stays on 6.x for now (7.x needs a client and migration-flow change).
