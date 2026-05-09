# syntax=docker/dockerfile:1.7
# Aurora Realtime — bootstrap image (one-shot first-boot init).
#
# Boots the entire stack from "fresh database + empty bucket" to "demo
# workspace + room + api key + webhook endpoint" in a single idempotent
# pass. Runs to completion before api / worker start.

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

# ---------- deps ----------
FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY pnpm-lock.yaml* ./
COPY apps/bootstrap/package.json apps/bootstrap/
COPY packages packages
RUN pnpm install --filter @aurora/bootstrap... || pnpm install

# ---------- prod (runs via tsx — see api.Dockerfile rationale) ----------
FROM deps AS prod
ENV NODE_ENV=production
COPY apps/bootstrap apps/bootstrap
# The migrate step reads ./drizzle relative to packages/db; we already
# have packages/* copied, so the migration files come along with deps.
CMD ["pnpm", "--filter", "@aurora/bootstrap", "exec", "tsx", "src/index.ts"]
