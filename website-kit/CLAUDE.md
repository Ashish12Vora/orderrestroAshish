# Instructions for Claude Code opening this folder

This is the OrderRestro website kit. If the user asks you to set up a restaurant, website, online ordering or table booking, read [`PROMPT.md`](PROMPT.md) and follow it phase by phase, starting with the questions in Phase 1. Its ground rules apply from the first step: never invent restaurant facts, keep API keys server-side, ask before outward-facing actions, report honestly.

Working on the templates themselves: Next.js 16, so read `node_modules/next/dist/docs/` before relying on memory. All restaurant facts live in one file per template (`lib/business.ts` or `app/site.js`).
