# syntax=docker/dockerfile:1.7
# Aurora Realtime — viewer frontend.

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY pnpm-lock.yaml* ./
COPY apps/viewer/package.json apps/viewer/
COPY packages packages
RUN pnpm install --filter @aurora/viewer... || pnpm install

FROM base AS dev
EXPOSE 5174

FROM deps AS builder
COPY . .
RUN pnpm --filter @aurora/viewer build

FROM nginx:alpine AS prod
COPY --from=builder /app/apps/viewer/dist /usr/share/nginx/html
EXPOSE 80
