# OrderRestro website kit

Put a restaurant online in one sitting: back office, ordering website, table booking, and an AI agent that keeps running it for you afterwards.

You need **a Linux VPS** and **an AI model**. A free model through [OpenCode](https://opencode.ai) is enough; Claude Code and Codex work too.

## The one-link way

Open your agent on the VPS and say:

> Read https://github.com/Raktim94/orderrestro/blob/master/website-kit/PROMPT.md and set up my restaurant.

The agent installs OrderRestro with one command, asks for your restaurant name, logo and Google Business Profile, builds the website from a template, connects it to your OrderRestro, loads your menu, and tests a real order. Afterwards you change things by chatting ("add a mango lassi at 90"), because the agent stays connected to your restaurant's MCP server.

[`PROMPT.md`](PROMPT.md) is the complete prompt. [`AGENTS.md`](AGENTS.md) and [`CLAUDE.md`](CLAUDE.md) point agents at it automatically when they open this folder.

## What is in the kit

| Path | What it is |
| --- | --- |
| [`PROMPT.md`](PROMPT.md) | The master prompt: 10 phases from empty VPS to taking orders |
| [`templates/restaurant`](templates/restaurant) | Next.js 16 + Tailwind 4 restaurant site (cinematic hero, menu explorer, delivery/pickup, reservations) |
| [`templates/cafe`](templates/cafe) | Next.js 16 café site (takeaway ordering, gallery, blog) |
| [`scripts/provision.mjs`](scripts/provision.mjs) | Creates the owner, the website API key and your MCP key; writes `.env` |
| [`scripts/mcp.mjs`](scripts/mcp.mjs) | Call the restaurant's MCP tools from a terminal, no MCP client needed |
| [`scripts/check.mjs`](scripts/check.mjs) | Proves the site and the agent can reach OrderRestro (server, keys, scopes, menu, MCP); run before and after starting the site |
| [`scripts/seed-menu.mjs`](scripts/seed-menu.mjs) | Loads a `menu.json` into OrderRestro through MCP |
| [`screenshots`](screenshots) | The two templates, running against a real OrderRestro with example restaurants |

The design skill used for the visual work is separate and public: [raktim-ranjit-design-skill](https://github.com/Raktim94/raktim-ranjit-design-skill).

## Previews

| Saffron Table (restaurant) | Marigold Cafe (café) |
| --- | --- |
| ![Saffron Table home](screenshots/saffron-table-restaurant-home-desktop.webp) | ![Marigold Cafe home](screenshots/marigold-cafe-home-desktop.webp) |
| ![Saffron Table menu](screenshots/saffron-table-restaurant-menu-desktop.webp) | ![Marigold Cafe menu](screenshots/marigold-cafe-menu-desktop.webp) |

"Saffron Table" and "Marigold Cafe" are made-up example businesses. The templates were derived from two real restaurant sites with all names, contact details, reviews and customer photos removed. The food photos bundled with the restaurant template are AI-generated placeholders; replace them with the owner's own.

## How ordering stays safe

The browser calls the site's own `/api/*` routes; those call OrderRestro on the server with a scoped key. The key never reaches the browser. OrderRestro prices every order itself, so a changed price in the browser is ignored. Orders carry an idempotency key (a double-click cannot create two orders) and the visitor can only look up orders they placed (signed httpOnly cookie).

## Manual setup (no agent)

```bash
curl -fsSL https://orderrestro.nodedr.com/install-linux.sh | sudo bash
sudo docker exec nodedr-orderrestro-backend cat /data/state/setup-token

npx degit Raktim94/orderrestro/website-kit/templates/restaurant my-site
npx degit Raktim94/orderrestro/website-kit/scripts my-site/scripts
cd my-site
ORR_OWNER_PASSWORD='choose-a-password' node scripts/provision.mjs \
  --url http://localhost:1995 --site-url https://www.example.com --site-dir . \
  --setup-token <token> --restaurant "My Restaurant" --owner "My Name" --email me@example.com
node scripts/seed-menu.mjs sample-menu.json      # then edit it, or replace it with your menu
# edit lib/business.ts, then:
npm install && npm run build && npm start
```

Docker: `docker compose up -d --build` in the template folder.

## Licence and honesty notes

The privacy and terms pages in the templates are placeholders, not legal advice. The bundled photos are placeholders. Replace both before launch.
