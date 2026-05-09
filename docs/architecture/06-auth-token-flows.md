# Auth & Token Flows

Three token classes, three audiences, three lifetimes.

| Class     | Audience           | TTL     | Where used              | Carrier                  |
| --------- | ------------------ | ------- | ----------------------- | ------------------------ |
| `session` | `aurora-dashboard` | 12 h    | Dashboard UI            | `Authorization: Bearer`  |
| `api`     | `aurora-api`       | 1 h     | Backend integrations    | Derived from API key     |
| `embed`   | `room:<roomId>`    | ≤ 5 min | Browser viewer / iframe | URL param + WS handshake |

All three are HS256 JWTs, issued by `iss=aurora-realtime`, signed with `JWT_SECRET`. See [packages/auth-core/src/jwt.ts](../../packages/auth-core/src/jwt.ts).

## Dashboard session flow

```
browser                api (Fastify)                postgres
  │                        │                            │
  │── POST /v1/auth/login ─▶│                           │
  │                        │── select user by email ──▶ │
  │                        │── verifyPassword (argon2)  │
  │                        │── select first membership ▶│
  │                        │── signSessionToken         │
  │◀─── { token, user } ───│                            │
  │                        │                            │
  │── GET /v1/auth/me ────▶│ verifyToken (aud=dashboard)│
  │◀─── { userId, ws } ────│                            │
```

Refresh: bidirectional rotation lands in Phase 1 (refresh token + sliding window).

## Backend integration (API key)

```
customer app              api                       postgres
   │                       │                            │
   │── POST /v1/rooms       │  Authorization: Bearer ak_live_… │
   │      X-Idempotency-Key │                            │
   │ ─────────────────────▶│                            │
   │                       │  parseApiKey + look up by prefix
   │                       │  argon2 verify(secret, hash)
   │                       │  scope check (rooms:write)  │
   │                       │  idempotency.acquire(req:rooms.create:<key>)
   │                       │  …perform…                 │
   │◀── { room } ──────────│                            │
```

API keys NEVER leave the customer's backend. The browser uses publishable keys + embed tokens (next section) instead.

## Browser embed flow (Stripe pattern)

```
                          customer backend
                                 │
                  publishable    │  POST /v1/embed/token
                  key + identity │  Authorization: Bearer ak_live_…
                                 ▼
                            ┌────────┐
                            │  api   │ mints embed JWT
                            └───┬────┘ aud=room:<id>, exp=5m
                                │
              ┌─── { token } ◀──┘
              ▼
        customer browser
              │
              │ <RealtimeRoom token="…" />
              ▼
   ┌──────────────────────────────────────────────────┐
   │            Aurora WS gateway                     │
   │  verifyWsConnection(token, expectedRoomId, conn) │
   │   - jose verify (sig + iss + aud + exp)          │
   │   - cls === 'embed'                              │
   │   - roomId matches URL                           │
   │   - idempotency.acquire(`ws:<jti>:<conn>`)       │
   └──────────────────────────────────────────────────┘
```

## Replay & rotation

| Defense                        | Where                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------- |
| Audience binds token to a room | `aud=room:<roomId>` enforced in `verifyWsConnection`.                            |
| Replay defense                 | `(jti, connectionId)` reservation in idempotency store.                          |
| Short TTL on browser tokens    | ≤ 5 minutes; client transparently re-mints.                                      |
| API key rotation               | Customer issues a new key, old key gets `revoked_at`. Both valid during overlap. |
| JWT secret rotation            | Phase 1 adds JWKS-style key versioning.                                          |

## Scope model

API keys carry an array of scopes. Routes call `request.requireScope('rooms:write')`. The `*` scope is reserved for the workspace owner's root key.

Scopes (initial set, see [packages/auth-core/src/rbac.ts](../../packages/auth-core/src/rbac.ts)):

```
*               rooms:read     rooms:write
live:read       live:write     chat:read      chat:write
recordings:read recordings:write
analytics:read
webhooks:read   webhooks:write
```

## Failure modes

| Scenario               | Behavior                                                                        |
| ---------------------- | ------------------------------------------------------------------------------- |
| Stolen browser token   | Bound to one room + 5 min + replay-protected per conn.                          |
| Stolen API key         | Customer revokes via dashboard → `revoked_at` set; index excludes revoked rows. |
| JWT secret leak        | Rotate via JWKS (Phase 1), invalidate all sessions, force re-auth.              |
| Brute-force login      | Rate limiter at 300/min per IP/key (default).                                   |
| Cross-room token reuse | `audience` mismatch → 401 immediately.                                          |
