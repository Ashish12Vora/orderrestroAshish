# Saffron Table: restaurant template

Next.js 16 + Tailwind 4 restaurant website with delivery/pickup ordering and table reservations through [OrderRestro](https://orderrestro.nodedr.com). "Saffron Table" is a made-up example.

- Facts (name, phone, address, hours, cuisines, order types, minimum order, currency): `lib/business.ts`. schema.org JSON-LD, sitemap and FAQ read from it.
- Dishes and photos: `lib/dishes.ts` (matched to live menu items by name). One photo per dish. The bundled photos are AI-generated placeholders. Replace them with your own.
- Ordering: `app/api/{menu,order,reservation,delivery-quote}` call OrderRestro server-side with a scoped key (`lib/orderrestro-server.ts`). The key never reaches the browser.
- Environment variables: `.env.example`; `../scripts/provision.mjs` creates them for you.
- Load the sample menu into OrderRestro: `node ../scripts/seed-menu.mjs sample-menu.json`.

```bash
npm install && npm run build && npm start      # or: docker compose up -d --build
```

The privacy and terms pages are placeholders (see the `TEMPLATE NOTE`), not legal advice.

Full walk-through for an AI agent: [`../../PROMPT.md`](../../PROMPT.md).
