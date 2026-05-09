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

FROM deps AS builder
COPY . .
RUN pnpm --filter @aurora/worker build

FROM base AS prod
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder /app/apps/worker/package.json ./apps/worker/
CMD ["node", "apps/worker/dist/index.js"]
