# Marigold Cafe: café template

Next.js 16 café website with takeaway ordering through [OrderRestro](https://orderrestro.nodedr.com). "Marigold Cafe" is a made-up example.

- Facts (name, phone, address, hours, menu, schema.org data): `app/site.js`, the only file you need to edit first.
- Photos: `public/photos`, mapped in `app/photos.js`. The bundled photos are placeholders. Replace them with your own.
- Ordering: `app/api/order*` call OrderRestro server-side. Environment variables are in `.env.example`; `../scripts/provision.mjs` creates them for you.
- Load the sample menu into OrderRestro: `node ../scripts/seed-menu.mjs sample-menu.json`.

```bash
npm install && npm run build && npm start      # or: docker compose up -d --build
```

Full walk-through for an AI agent: [`../../PROMPT.md`](../../PROMPT.md).
