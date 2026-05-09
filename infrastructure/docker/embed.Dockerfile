# syntax=docker/dockerfile:1.7
# Aurora Realtime — embed iframe (minimal bundle).

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY pnpm-lock.yaml* ./
COPY apps/embed/package.json apps/embed/
COPY packages packages
RUN pnpm install --filter @aurora/embed... || pnpm install

FROM base AS dev
EXPOSE 5175

FROM deps AS builder
COPY . .
RUN pnpm --filter @aurora/embed build

FROM nginx:alpine AS prod
COPY --from=builder /app/apps/embed/dist /usr/share/nginx/html
EXPOSE 80
