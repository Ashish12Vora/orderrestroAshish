# Restaurant workflow kit: master prompt for an AI coding agent

> **Owner: paste this whole file (or just the repo link, see README) into Claude Code, Codex, OpenCode or any coding agent, on a fresh VPS.**
> You need two things: a Linux VPS (Ubuntu or Debian, 2 GB RAM, root/sudo) and an AI model. A free model through OpenCode is enough.

---

You are setting up a complete restaurant workflow for a restaurant owner: an **OrderRestro** back office (POS, orders, kitchen, reservations, delivery, staff), a **Next.js website** that takes food orders and table bookings, and a **live MCP connection** so you can keep changing the restaurant from chat afterwards. Work through the phases in order. Do each one, check it worked, then move on. Do not ask permission for routine steps. Stop and ask the owner only where a phase says **ASK**.

Kit location: https://github.com/Raktim94/orderrestro/tree/master/website-kit

## Ground rules (these override everything below)

1. **Never invent facts.** Name, address, phone, hours, prices, dishes, reviews, awards and photos come from the owner or from their Google Business Profile. If a fact is missing, leave it out or mark it `TODO` in `lib/business.ts` and tell the owner at the end. Never write fake reviews or ratings.
2. **Secrets stay server-side.** The OrderRestro API key and MCP key live only in `.env` and `.orderrestro/credentials.env` (both git-ignored, mode 600). Never print them, never put them in client code, never prefix them with `NEXT_PUBLIC_`, never commit them. The owner's password goes in the `ORR_OWNER_PASSWORD` environment variable only, never on a command line.
3. **The browser never talks to OrderRestro directly.** Pages call the site's own `/api/*` routes; those routes call OrderRestro server-side. OrderRestro prices every order itself, so a customer cannot change a price from the browser.
4. **Ask before anything outward-facing or hard to undo:** pointing a domain, opening firewall ports, deleting data, publishing to GitHub. Routine local edits need no permission.
5. **Report honestly.** At the end say exactly what you verified (with the command or URL) and what you could not.
6. Next.js moves fast. Before editing framework-level code, read the docs bundled in `node_modules/next/dist/docs/` if present rather than trusting memory.

## Phase 0: Check the machine

```bash
. /etc/os-release && echo "$PRETTY_NAME"; uname -m; free -h | head -2; df -h / | tail -1; node -v 2>/dev/null; git --version
```

Need Ubuntu/Debian on amd64 or arm64, about 2 GB RAM and 10 GB free disk. Install `git`, `curl` and Node.js 22 or newer if they are missing (`curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs git curl`). Check that you have root or passwordless sudo.

## Phase 1: ASK the owner for the business basics

Ask these in one message, then wait:

1. **Restaurant name** and **logo** (a file path, a URL, or "none yet": then a clean text wordmark is used).
2. **Google Business Profile link** (the Google Maps share link). You will read name, address, phone, hours, categories, rating and photos from it. Tell the owner you only use what is public and will confirm anything uncertain.
3. **What the site should do**: delivery, pickup, dine-in table booking (any combination).
4. **Domain** the site and the back office should live on (for example `www.example.com` and `orders.example.com`) or "none yet, use the server IP for now".
5. **An owner email and a password** for the back office login. Tell the owner the password is stored nowhere else.

Fetch the Google Business Profile if you can reach it (a web fetch or a browser). If you cannot read it, ask the owner to paste the address, phone, hours and a short description instead. Never guess them.

## Phase 2: Install OrderRestro on this server

```bash
curl -fsSL https://orderrestro.nodedr.com/install-linux.sh | sudo bash
```

This installs a `.deb` that runs OrderRestro in Docker. It listens on `http://localhost:1995`. Verify:

```bash
curl -fsS http://localhost:1995/api/health          # {"status":"ok"}
curl -fsS http://localhost:1995/api/v1/auth/setup-status   # {"isSetup":false,...}
```

The first owner account needs a one-time **setup token** (it stops strangers claiming a fresh server):

```bash
sudo docker exec nodedr-orderrestro-backend cat /data/state/setup-token
```

Keep the token in a shell variable. Do not print it into logs you will share.

## Phase 3: Domain and HTTPS (skip if the owner has no domain yet)

Pick one and tell the owner which:

- **Cloudflare Tunnel** (best when the domain is on Cloudflare; no open ports). Install `cloudflared`, then ASK the owner to run `cloudflared tunnel login` themselves (it prints a browser link). Then:
  ```bash
  cloudflared tunnel create restaurant                       # prints the tunnel id and writes ~/.cloudflared/<id>.json
  cloudflared tunnel route dns restaurant orders.<domain>
  cloudflared tunnel route dns restaurant www.<domain>
  ```
  Write `~/.cloudflared/config.yml` (this shape passes `cloudflared tunnel ingress validate`; the last rule is required):
  ```yaml
  tunnel: <tunnel id>
  credentials-file: /home/<user>/.cloudflared/<tunnel id>.json
  ingress:
    - hostname: orders.<domain>
      service: http://localhost:1995
    - hostname: www.<domain>
      service: http://localhost:3000
    - service: http_status:404
  ```
  Run `cloudflared tunnel ingress validate`, then `sudo cloudflared service install` so it survives reboots.
- **Caddy** (any DNS provider; automatic certificates). ASK the owner to point both DNS A records at the server IP first. Then `sudo apt-get install -y caddy` and write `/etc/caddy/Caddyfile`:
  ```
  orders.<domain> {
  	reverse_proxy localhost:1995
  }
  www.<domain> {
  	reverse_proxy localhost:3000
  }
  ```
  Run `sudo caddy validate --config /etc/caddy/Caddyfile`, then `sudo systemctl reload caddy`. Open ports 80 and 443 only.

Until a domain exists, use `http://<server-ip>:1995` for the back office and run the site on port 3000.

## Phase 4: Create the restaurant, the keys and the website folder

1. Choose the template and copy it:
   - `restaurant`: full restaurant, cinematic hero, menu explorer, reservations, delivery and pickup.
   - `cafe`: warm café, takeaway ordering, blog, gallery.
   ```bash
   mkdir -p ~/site && cd ~/site
   npx --yes degit Raktim94/orderrestro/website-kit/templates/restaurant . --force     # or .../cafe
   npx --yes degit Raktim94/orderrestro/website-kit/scripts ./scripts --force
   ```
2. Provision. This registers the owner (with the setup token), creates a website API key locked to one location, creates your personal MCP key, and writes `.env` and `.orderrestro/credentials.env`:
   ```bash
   ORR_OWNER_PASSWORD='<owner password>' node scripts/provision.mjs \
     --url http://localhost:1995 --site-url https://www.<domain> --site-dir . \
     --setup-token "$SETUP_TOKEN" --restaurant "<Restaurant name>" --owner "<Owner name>" --email <owner email>
   ```
   Use the public back-office URL for `--url` once the domain works (the website calls it server-side, so `http://localhost:1995` is fine on the same machine). It prints key tails only. If it says the server is already set up, it signs in with the owner email and password instead.

### Phase 4b: Prove the site can reach OrderRestro (do this before styling anything)

```bash
node scripts/check.mjs
```

It checks, without changing anything or printing secrets: the server answers, the website key works and matches the location, the menu is readable, the key has the orders and reservations scopes, and the MCP key works. **Every line must be `ok`** (a `warn` for an empty menu is fine at this point). Each failure prints its fix. Common ones: a wrong `ORDERRESTRO_URL` (it must be the bare address with no `/api`), a revoked key (re-run `provision.mjs`), and **Docker**: inside a container `localhost` is the container itself, so when the site runs with `docker compose` use `ORDERRESTRO_URL=http://host.docker.internal:1995` (the compose file maps it) or the public https address.

## Phase 5: Make the site theirs

1. **Load the design skill first**, because the templates are a starting point and the result must not look like a template:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/Raktim94/raktim-ranjit-design-skill/main/install.sh | bash
   ```
   Claude Code: restart or `/skills`. Other agents: read `~/.claude/skills/raktim-ranjit-design-skill/MASTER-PROMPT.md` and follow it. Write the Design Read (who the restaurant is, who visits, the one job of the page, one deliberate design choice) before touching code.
2. Edit **one file** for the facts: `lib/business.ts` (restaurant template) or `app/site.js` (café template). Name, phone, address, hours, cuisines, social links, geo coordinates, order types, minimum order, currency. Everything else (header, footer, schema.org JSON-LD, sitemap, FAQ) reads from it.
3. Replace the logo component (`components/Logo.tsx`, or the café's logo in `app/site.js`) and the icons in `app/`. Put the owner's real photos in `public/` and point `lib/dishes.ts` / `app/photos.js` at them. **One real photo per dish; never reuse an image across dishes.** The bundled food photos are placeholders: replace them, and never use photos the owner has no right to.
4. Rewrite the About, FAQ and privacy/terms text from facts you have. The privacy and terms pages carry a `TEMPLATE NOTE`: tell the owner to have them reviewed before launch.
5. Keep the pattern that makes ordering safe: do not remove `lib/orderrestro-server.ts`, the `/api/*` routes, the idempotency key on orders, or the signed order cookie.

## Phase 6: Connect to the restaurant's MCP and load the real menu

Connect yourself so you can manage the restaurant from chat. The MCP endpoint is `<back-office URL>/api/v1/mcp` (Streamable HTTP) with the bearer key `ORDERRESTRO_MCP_KEY` from `.orderrestro/credentials.env`.

- **Claude Code:** `claude mcp add --transport http restaurant <url>/api/v1/mcp --header "Authorization: Bearer $ORDERRESTRO_MCP_KEY"`
- **OpenCode** (`opencode.json`): `{"mcp":{"restaurant":{"type":"remote","url":"<url>/api/v1/mcp","headers":{"Authorization":"Bearer {env:ORDERRESTRO_MCP_KEY}"}}}}`
- **Codex** (`~/.codex/config.toml`): `[mcp_servers.restaurant]` with `url = "<url>/api/v1/mcp"` and `bearer_token_env_var = "ORDERRESTRO_MCP_KEY"`.
- **No MCP client?** `node scripts/mcp.mjs tools` lists the tools and `node scripts/mcp.mjs call <tool> '<json>'` calls one. It reads `.orderrestro/credentials.env` itself.

The MCP key acts with the **owner's permissions**. Treat it like the owner's password.

Then build the menu. Use the owner's real menu (a photo, PDF, or the Google Business Profile menu). Write it as `menu.json` (see `templates/*/sample-menu.json` for the shape) and load it:

```bash
set -a; . .orderrestro/credentials.env; set +a
node scripts/seed-menu.mjs menu.json --image-base https://www.<domain>
```

Items appear on the website straight away (categories are created with "Show on website" on). Re-running skips what exists. If a price is unknown, ASK; never guess prices. Keep `lib/dishes.ts` / `app/site.js` in step so descriptions and photos match the live dishes by name.

Delivery needs zones: ASK for the pincodes served, fees and minimums, then create them in the OrderRestro back office under Delivery (or ask the owner to). Without zones, delivery orders are accepted without a fee.

## Phase 7: Build, run and keep it running

```bash
cd ~/site && npm install && npm run build
```

Run it as a service so it survives reboots. Create `/etc/systemd/system/restaurant-site.service` with `WorkingDirectory=/home/<user>/site`, `EnvironmentFile=/home/<user>/site/.env`, `Environment=PORT=3000`, `ExecStart=/usr/bin/npm start`, `Restart=always`, `User=<user>`, then `sudo systemctl enable --now restaurant-site`. (Or `docker compose up -d --build`; a `Dockerfile` and `docker-compose.yml` are included.)

## Phase 8: Prove ordering works end to end

Do all of this and show the owner the output (hide secrets). Start the site with `PORT=3000 npm start`, then run `node scripts/check.mjs --site http://localhost:3000`: every line must be `ok` (the café template legitimately has no `/api/menu`).

1. Menu: the restaurant template serves it at `curl -s localhost:3000/api/menu`; the café template renders its menu from `app/site.js`, so open `/menu` and compare it with `curl` of OrderRestro's `GET /api/v1/integrations/locations/<id>/menu` (Bearer = the website key from `.env`, never print it). You need the menu item ids from that call for the order test.
2. Place a test **takeaway** order through the site's `/api/order` route (both templates have it) (use the menu item ids from step 1, name "Test", the owner's phone). Expect HTTP 200 or 201 with an order id.
3. Open the OrderRestro back office, sign in as the owner, and confirm the order appears with the right total. Then **cancel the test order** (`cancel_order` over MCP, or in the back office) so it does not reach the kitchen. Tell the owner you did this.
4. Restaurant template only (the café template has no booking route; skip this and step 5 for it): place a test reservation through `/api/reservation` and confirm it appears under Reservations. Cancel it too (`update_reservation_status` over MCP, or in the back office).
5. Restaurant template, if delivery is on: request an out-of-zone pincode and confirm the site answers "we don't deliver there yet" with the restaurant's phone and WhatsApp link.
6. Screenshot the home page and menu at 375, 768 and 1440 px and look at them. Fix overflow, clipped text and anything that still looks like the template.
7. Run the design skill's `scripts/slop-scan.mjs` and fix what it flags. Run an accessibility pass: colour contrast, focus rings, labels on every form field, alt text.

## Phase 9: Hand over

Give the owner a short plain list, no jargon:
- The two web addresses (site, back office) and how to log in.
- What works now: orders, pickup/delivery, table booking.
- What still needs them: anything marked `TODO`, reviewed privacy and terms text, delivery zones, real photos, payment setup if they want online payment, the printer/kitchen display setup.
- How to change things later: **just tell you in chat** ("add a mango lassi at 90", "close tomorrow", "show me today's orders"), because you are connected to the restaurant's MCP.
- Where the keys are, and that they can revoke them in OrderRestro under Settings > API Keys.
- Back-ups: the OrderRestro data lives in the Docker volume managed by the `.deb`; offer to set up a nightly dump.

If something fails, read the error, fix the cause, retry once, and if it still fails tell the owner exactly what failed and what you tried. Do not fake success.
