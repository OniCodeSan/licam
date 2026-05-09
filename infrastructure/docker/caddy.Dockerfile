# syntax=docker/dockerfile:1.7
# Aurora Realtime — Caddy reverse proxy.
#
# Caddy was chosen over nginx for the prod experience because:
#   - auto-HTTPS via Let's Encrypt with zero config
#   - WS-aware out of the box (no `map $http_upgrade` boilerplate)
#   - dev mode (auto_https off) works on localhost with no certs

FROM caddy:2-alpine
COPY infrastructure/caddy/Caddyfile /etc/caddy/Caddyfile
EXPOSE 80 443
