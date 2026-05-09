# Cross-Node Readiness

Aurora's API + worker are designed to run as N replicas behind a load balancer. This doc captures what's already wired and what to verify before going multi-node in production.

## What's wired now

### Socket.IO Redis adapter

Every API node runs `@socket.io/redis-adapter`:

```ts
const subRedis = pubRedis.duplicate();
io.adapter(createAdapter(pubRedis, subRedis));
```

This makes `io.to('room:<id>').emit(...)` fan out across every node hosting at least one socket in that room. Pub uses the existing client; sub gets a duplicated connection because ioredis blocks the main client while subscribed.

### Stateless REST handlers

No in-memory caches besides:

- `state` Map in the gateway — keyed by `socket.id`, naturally per-node.
- The 60 s API-key principal cache in Redis — already shared.

Anything that needs to be globally consistent goes through Postgres or Redis.

### Per-room presence in Redis

`aurora:presence:room:<roomId>` is a single sorted set in Redis. Every node's `PresenceRegistry` reads/writes the same keys, so `presence.count(roomId)` returns the global count.

### Postgres advisory lock for `live_session` creation

`ensureActiveSession` takes `pg_advisory_xact_lock` keyed off the room UUID. The lock is per-cluster, not per-node, so two nodes racing to mint a join-token for the same room serialize correctly.

### Idempotency store in Redis

`(jti, connectionId)` reservations and `eventId` dedupes use one shared Redis namespace; replay defense holds across nodes.

### Reaper

Single-instance by design. With multiple workers, one MUST hold the lease at a time (see follow-ups below). For Phase 1.5, deploy with `replicas: 1` for the worker. The reaper's idempotency makes accidental concurrent passes safe but wasteful.

## What to verify before going N-node

### 1. Socket.IO sticky sessions at the LB

A single Socket.IO connection MUST stay on the same node (long polling fallback breaks otherwise). With the websocket-only configuration in our gateway, the LB's hash-by-IP or hash-by-cookie are both fine; the harness uses `transports: ['websocket']` to skip polling entirely.

**Quick check:** `curl -s http://api.aurora.local/socket.io/?EIO=4` from two different LB endpoints — should both 200, no flapping.

### 2. Cross-node broadcast smoke test

Spin up two API replicas behind nginx round-robin:

```yaml
# docker-compose.override.yml (sketch)
services:
  api:
    deploy:
      replicas: 2
```

Run two `apps/loadtest` clients connecting to the same room from different LB hops, assert that one's `participant:joined` arrives at the other.

### 3. Presence consistency

With 2 API nodes, run 100 simulated clients in `steady` for 60 s, then read `aurora_room_participants` on each node. Sum should equal global count (presence in Redis), each node's local gauge will be a partial.

### 4. Reaper leasing

Until reaper leasing lands, run exactly ONE worker process. To avoid foot-guns, document this in deployment runbooks and set `replicas: 1` for the worker in compose / Helm.

## Follow-ups (Phase 2+ readiness)

| Item                                 | Effort | Why                                                                           |
| ------------------------------------ | ------ | ----------------------------------------------------------------------------- |
| Reaper leasing via `SET NX` lock     | S      | Allows multiple worker replicas without duplicate passes.                     |
| Per-node connect-rate limiter        | S      | Defends against WS-handshake floods that bypass the REST rate-limiter.        |
| Distributed `roomParticipants` gauge | M      | Today the gauge is per-node; an aggregator (Phase 6) sums across replicas.    |
| BullMQ shared queues                 | M      | Phase 4: workers across nodes pull from the same queues.                      |
| Postgres read replicas               | L      | Phase 6: route analytics queries off the OLTP primary.                        |
| Multi-region deployment              | XL     | Phase 7+: separate planes per region; LiveKit cluster spans regions natively. |

## Operator runbook for "scale to 2 nodes"

```bash
# 0. Stack already up + healthy.
# 1. Add a docker-compose override that scales API.
docker compose -f infrastructure/compose/docker-compose.yml \
  -f infrastructure/compose/docker-compose.dev.yml \
  up -d --scale api=2 --no-recreate
# 2. Inspect:
docker compose ps api
# 3. Verify cross-node fanout via the loadtest:
pnpm --filter @aurora/loadtest dev -- --scenario=fanout --api-key=$APIKEY --concurrency=50 --duration=30
# 4. Check /metrics on each replica:
docker compose exec aurora-api wget -qO- http://localhost:3000/metrics | grep aurora_ws_connections_active
```

If this all passes, you're cross-node-ready.
