# syntax=docker/dockerfile:1.7
# Aurora Realtime — devbox image (webhook inspector + activity simulator).

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

# ---------- deps ----------
FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY pnpm-lock.yaml* ./
COPY apps/devbox/package.json apps/devbox/
COPY packages packages
RUN pnpm install --filter @aurora/devbox... || pnpm install

# ---------- dev (used by docker-compose.dev.yml) ----------
FROM base AS dev
EXPOSE 4040
# Source is bind-mounted at runtime; install runs via compose `command`.

# ---------- prod ----------
FROM deps AS prod
ENV NODE_ENV=production
COPY apps/devbox apps/devbox
EXPOSE 4040
# Default to the inspector. Override `command` in compose to run activity-sim.
CMD ["pnpm", "--filter", "@aurora/devbox", "inspector"]
