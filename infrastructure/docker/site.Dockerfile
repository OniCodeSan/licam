# syntax=docker/dockerfile:1.7
# Licam Realtime — marketing site image (static SPA served by nginx).

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

# ---------- deps ----------
FROM base AS deps
# Copy the root manifests + the base tsconfig (apps/site/tsconfig.json
# extends ../../tsconfig.base.json — without it tsc errors with TS5083
# and Bundler resolution falls back to commonjs which then triggers TS5095).
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY pnpm-lock.yaml* ./
COPY apps/site/package.json apps/site/
COPY packages packages
RUN pnpm install --filter @licam/site... || pnpm install

# ---------- builder ----------
FROM deps AS builder
COPY apps/site apps/site
COPY docs docs
RUN pnpm --filter @licam/site build

# ---------- prod (static) ----------
FROM nginx:alpine AS prod
COPY --from=builder /app/apps/site/dist /usr/share/nginx/html
# macOS-built copies sometimes carry restrictive permissions; force them.
RUN chmod -R a+rX /usr/share/nginx/html
# History-API fallback isn't needed (we use hash routing) but we still
# want a 404 page that's actually our SPA.
RUN sed -i \
  's|index  index.html index.htm;|index  index.html;\n        try_files $uri $uri/ /index.html;|' \
  /etc/nginx/conf.d/default.conf
EXPOSE 80
