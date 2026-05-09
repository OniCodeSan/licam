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

# ---------- builder ----------
FROM deps AS builder
COPY . .
RUN pnpm --filter @aurora/api build

# ---------- prod ----------
FROM base AS prod
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=6 \
  CMD wget -qO- http://localhost:3000/healthz || exit 1
CMD ["node", "apps/api/dist/server.js"]
