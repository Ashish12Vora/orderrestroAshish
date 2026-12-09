# Building and running the Docker images by hand

`./install.sh` and `docker compose up -d --build` do this for you. This page is
the same thing step by step, for when you want to build the images yourself, on
a machine without the app's Node tooling, or to run the checks before shipping.

Everything below runs from the **repository root**. Both Dockerfiles are written
for the monorepo root as build context (`context: .` in `docker-compose.yml`) —
building them with `apps/backend` or `apps/web` as the context fails, because
they copy `pnpm-workspace.yaml`, `packages/types` and the lockfile.

## 1. Prerequisites

- Docker Engine 24+ with Compose v2 (`docker compose version`).
- About 4 GB free disk for the build cache and images.
- Network access to the npm registry (the images install dependencies during
  the build; there is no vendored `node_modules`).
- A `.env` in the repository root:

```bash
cp .env.example .env
```

Set at least `JWT_SECRET` and `POSTGRES_PASSWORD`, and `FRONTEND_ORIGIN` /
`HOST_PORT` if the app is not on `http://localhost:1995`. For online payments,
the backend also reads `INTEGRATION_SECRET_KEY` and `PUBLIC_BASE_URL` — they are
not in `.env.example`, but Compose picks them up from `.env` the same way (see
the backend service's comments in `docker-compose.yml`).

## 2. Build the images

```bash
# Backend (NestJS API). APP_VERSION is stamped into the image and shown in Settings.
docker build \
  -f apps/backend/Dockerfile \
  --build-arg APP_VERSION=dev \
  -t ghcr.io/raktim94/nodedr-restaurant-pos-backend:dev \
  .

# Web (Next.js). BACKEND_URL is baked into the Next rewrites at BUILD time, so it
# must point at the backend service name, not at the browser-facing host.
docker build \
  -f apps/web/Dockerfile \
  --build-arg BACKEND_URL=http://backend:4000 \
  -t ghcr.io/raktim94/nodedr-restaurant-pos-web:dev \
  .

# Optional: the one-click updater sidecar.
docker build -t ghcr.io/raktim94/nodedr-restaurant-pos-updater:latest ./updater
```

`docker compose build` does the three builds with the same arguments and tags
(`APP_VERSION` from `.env`); use whichever you prefer:

```bash
docker compose build
```

Both app builds take a while: they run `pnpm install --frozen-lockfile` with the
full workspace, compile `packages/types`, generate the Prisma client (backend)
and run `next build` (web). The backend build also compiles the `usb` native
addon, which needs the Alpine build toolchain the Dockerfile installs — this is
why the build cannot be trimmed to a `node:22-alpine` image with only
production dependencies.

## 3. Start the stack

The backend image is tagged exactly as `docker-compose.yml` expects, so start
without rebuilding:

```bash
docker compose up -d
```

- `postgres` (Postgres 16, only on the internal network)
- `backend` (port 4000, not published; `npx prisma migrate deploy && node dist/src/main.js`)
- `web` (published on `${HOST_PORT:-1995}` → 3000)
- `updater`

Open `http://localhost:1995`. The backend applies any pending migrations on
every start, so there is no separate migration step.

## 4. Check it came up

```bash
docker compose ps
docker compose logs -f backend     # wait for "Nest application successfully started"
docker compose exec backend npx prisma migrate status
curl -sf http://localhost:1995/api/health    # {"status":"ok"} — same probe install.sh waits on
```

The API and Swagger (`/api/docs`) are reachable only through the web container's
`/api` proxy; only the web port is published to the host.

## 5. Run the tests and typechecks in the build image

Use the builder stages. They hold the full workspace (`/repo`, dev dependencies
included, `pnpm` enabled), so nothing has to be installed on the host:

```bash
docker build --target builder -f apps/backend/Dockerfile -t orderrestro-backend-builder .

# Backend unit tests (Jest, rootDir apps/backend/src)
docker run --rm orderrestro-backend-builder \
  pnpm --filter @nodedr-restaurant/backend test

# One file
docker run --rm orderrestro-backend-builder \
  pnpm --filter @nodedr-restaurant/backend test public-menu.service

# Typecheck
docker run --rm orderrestro-backend-builder \
  pnpm --filter @nodedr-restaurant/backend typecheck
```

The runtime image has the workspace and dev dependencies but no `pnpm`, so a
one-off Jest run from its working directory works too:

```bash
docker run --rm ghcr.io/raktim94/nodedr-restaurant-pos-backend:dev \
  npx jest public-menu.service
```

The web typecheck needs the Next-generated types, so use its builder stage
(`next build` already fails the build on a type error):

```bash
docker build --target builder -f apps/web/Dockerfile -t orderrestro-web-builder .
docker run --rm orderrestro-web-builder pnpm --filter web typecheck
```

Unit tests do not need a database. The e2e suites do; point them at a scratch
database, never at a live installation:

```bash
docker run --rm --network host \
  -e DATABASE_URL='postgresql://nodedr:nodedr_dev_pw@localhost:5432/nodedr_restaurant' \
  orderrestro-backend-builder \
  pnpm --filter @nodedr-restaurant/backend test:e2e
```

## 6. Rebuild after a pull

```bash
git pull
docker compose up -d --build
```

Data lives in named volumes (`pg_data`, `uploads_data`, `state`) and is never
touched by a rebuild. Use `docker compose build --no-cache` when a dependency
change seems to have been masked by the layer cache, and

```bash
docker compose down          # keeps volumes
docker compose down -v       # DANGER: drops the database and uploads
```

only when you mean to start from an empty installation.

## Publishing (maintainers)

CI builds and pushes the same two images for `linux/amd64` and `linux/arm64`.
To reproduce a multi-arch build locally:

```bash
docker buildx build --platform linux/amd64,linux/arm64 \
  -f apps/backend/Dockerfile --build-arg APP_VERSION=1.45.0 \
  -t ghcr.io/raktim94/nodedr-restaurant-pos-backend:1.45.0 --push .
```

Keep the backend and web image version tags identical: the updater moves both
containers to the same version in one step.
