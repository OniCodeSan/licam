# syntax=docker/dockerfile:1.7
# Aurora Realtime — worker service image (BullMQ consumers).

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY pnpm-lock.yaml* ./
COPY apps/worker/package.json apps/worker/
COPY packages packages
RUN pnpm install --filter @aurora/worker... || pnpm install

FROM base AS dev

# Run via `tsx src/index.ts` in prod — see api.Dockerfile for rationale.
FROM deps AS prod
ENV NODE_ENV=production
COPY apps/worker apps/worker
CMD ["pnpm", "--filter", "@aurora/worker", "exec", "tsx", "src/index.ts"]
