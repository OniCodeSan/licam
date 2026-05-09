/**
 * Aurora Realtime — canonical metric registry.
 *
 * Phase 1.5 ships a Prometheus exporter only. The metric NAMES + LABELS
 * defined here are the contract: dashboards, alerts, and SLO definitions
 * will reference them. Add new metrics carefully and never rename existing
 * ones (rename = silent dashboard breakage).
 *
 * Conventions:
 *   - All metrics are prefixed `aurora_`.
 *   - Counter names end in `_total`.
 *   - Histogram names end in `_seconds` (always seconds).
 *   - Gauge names describe a level (`active`, `count`, `depth`).
 *
 * Usage from any service:
 *   import { metrics, registry } from '@aurora/shared/metrics';
 *   metrics.wsConnectTotal.inc({ result: 'ok' });
 *   const text = await registry.metrics();
 */
import { Counter, Gauge, Histogram, Registry } from 'prom-client';

export const registry = new Registry();

// Canonical labels we keep available to the default registry as well.
registry.setDefaultLabels({ app: 'aurora-realtime' });

// ---------- WebSocket connection lifecycle ----------
const wsConnectTotal = new Counter({
  name: 'aurora_ws_connect_total',
  help: 'WebSocket connect attempts.',
  labelNames: ['result', 'reason'] as const,
  registers: [registry],
});

const wsConnectionsActive = new Gauge({
  name: 'aurora_ws_connections_active',
  help: 'Currently established WebSocket connections.',
  registers: [registry],
});

const wsDisconnectTotal = new Counter({
  name: 'aurora_ws_disconnect_total',
  help: 'WebSocket disconnects, labelled by mapped reason.',
  labelNames: ['reason'] as const,
  registers: [registry],
});

const wsRateLimitDropTotal = new Counter({
  name: 'aurora_ws_rate_limit_drops_total',
  help: 'Inbound WS events rejected by the per-connection rate limiter.',
  labelNames: ['kind'] as const,
  registers: [registry],
});

const wsKilledByLimiterTotal = new Counter({
  name: 'aurora_ws_killed_by_limiter_total',
  help: 'Connections killed because cumulative violations crossed the threshold.',
  registers: [registry],
});

// ---------- Room participants ----------
const roomParticipants = new Gauge({
  name: 'aurora_room_participants',
  help: 'Active participants per room (in-process gauge — sum across nodes if you scale out).',
  labelNames: ['roomId'] as const,
  registers: [registry],
});

// ---------- Sessions ----------
const sessionStartedTotal = new Counter({
  name: 'aurora_session_started_total',
  help: 'live.started events emitted (one per fresh live_session).',
  registers: [registry],
});

const sessionEndedTotal = new Counter({
  name: 'aurora_session_ended_total',
  help: 'live.ended events emitted.',
  labelNames: ['reason'] as const,
  registers: [registry],
});

// ---------- Event bus / store ----------
const eventPublishedTotal = new Counter({
  name: 'aurora_event_published_total',
  help: 'Events successfully published to the bus.',
  labelNames: ['type'] as const,
  registers: [registry],
});

const eventPublishFailuresTotal = new Counter({
  name: 'aurora_event_publish_failures_total',
  help: 'Bus publish failures (a separate metric so we can SLO it independently).',
  labelNames: ['type'] as const,
  registers: [registry],
});

const eventPersistedTotal = new Counter({
  name: 'aurora_event_persisted_total',
  help: 'Events newly inserted into events.event_log.',
  labelNames: ['type'] as const,
  registers: [registry],
});

const eventDuplicateDropTotal = new Counter({
  name: 'aurora_event_duplicate_drops_total',
  help: 'Duplicate events that hit the unique constraint and were skipped.',
  labelNames: ['type'] as const,
  registers: [registry],
});

// ---------- Redis ----------
const redisOpDuration = new Histogram({
  name: 'aurora_redis_op_duration_seconds',
  help: 'Redis op latency.',
  labelNames: ['op'] as const,
  buckets: [0.0005, 0.001, 0.002, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

// ---------- Reaper ----------
const reaperRunTotal = new Counter({
  name: 'aurora_reaper_run_total',
  help: 'Number of reaper passes.',
  labelNames: ['outcome'] as const,
  registers: [registry],
});

const reaperOrphansRecoveredTotal = new Counter({
  name: 'aurora_reaper_orphans_recovered_total',
  help: 'Orphan participants the reaper closed out.',
  registers: [registry],
});

const reaperSessionsClosedTotal = new Counter({
  name: 'aurora_reaper_sessions_closed_total',
  help: 'Stale live_sessions the reaper ended.',
  registers: [registry],
});

// ---------- Public surface ----------
export const metrics = {
  wsConnectTotal,
  wsConnectionsActive,
  wsDisconnectTotal,
  wsRateLimitDropTotal,
  wsKilledByLimiterTotal,
  roomParticipants,
  sessionStartedTotal,
  sessionEndedTotal,
  eventPublishedTotal,
  eventPublishFailuresTotal,
  eventPersistedTotal,
  eventDuplicateDropTotal,
  redisOpDuration,
  reaperRunTotal,
  reaperOrphansRecoveredTotal,
  reaperSessionsClosedTotal,
} as const;

/**
 * Time a Redis operation. Use it in the few hot paths where latency
 * spikes correlate with user-visible problems (presence, idempotency).
 *
 *   const stop = timeRedisOp('zadd');
 *   try { await redis.zadd(...) } finally { stop() }
 */
export function timeRedisOp(op: string): () => void {
  const end = redisOpDuration.startTimer({ op });
  return () => end();
}
