# syntax=docker/dockerfile:1.7
# Aurora Realtime — API service image (Fastify control plane).

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat curl wget
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app
ENV PNPM_HOME=/root/.local/share/pnpm \
    PATH=/root/.local/share/pnpm:$PATH

# ---------- deps ----------
FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/
COPY packages packages
RUN pnpm install --filter @aurora/api... || pnpm install

# ---------- dev (used by docker-compose.dev.yml) ----------
FROM base AS dev
EXPOSE 3000
# Source is bind-mounted at runtime; install runs via compose `command`.

# ---------- prod ----------
# Run via `tsx src/server.ts` even in prod. Reason: workspace packages
# (@aurora/shared, @aurora/db, …) export `./src/*.ts` directly so dev tooling
# resolves symbols without a build step. Plain `node dist/server.js` can't
# load `.ts` through those exports; rewriting every package's exports map
# would leak deeply into all of dev, dashboards, tests. tsx adds ~50ms boot
# and a small RSS bump — acceptable for an internal control plane.
FROM deps AS prod
ENV NODE_ENV=production
COPY apps/api apps/api
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=6 \
  CMD wget -qO- http://localhost:3000/healthz || exit 1
CMD ["pnpm", "--filter", "@aurora/api", "exec", "tsx", "src/server.ts"]
