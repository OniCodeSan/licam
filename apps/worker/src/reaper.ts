/**
 * Abandoned-session reaper.
 *
 * Why we need this: when an API node dies mid-flight, sockets disconnect
 * abruptly and the per-socket onDisconnect handler never runs. The
 * `live_participants` row stays open (`left_at IS NULL`) and the row in
 * Redis presence ZSET goes stale.
 *
 * What it does (idempotent on every pass):
 *   1. Stale presence sweep: for every active room key in Redis, drop ZSET
 *      members whose score is older than `presenceTtlSeconds`. Records the
 *      evicted (roomId, connectionId) pairs.
 *   2. Orphan participant close: find live_participants rows with
 *      left_at IS NULL whose connection_id is NOT in the room's live ZSET
 *      AND whose joined_at is older than `participantStaleSeconds`. Set
 *      left_at = now() and emit a viewer.left event with reason='disconnected'.
 *   3. Empty session close: any live_session with ended_at IS NULL whose
 *      participants are all left_at IS NOT NULL gets ended_at = now() and
 *      a live.ended event.
 *
 * Idempotency:
 *   - Each emitted event uses a deterministic eventId derived from
 *     (sessionId, connectionId | sessionId, kind). The Postgres unique
 *     constraint on event_log.event_id dedupes if the reaper retries.
 *
 * Crash-safety:
 *   - All steps are individually idempotent — re-running drops nothing.
 *   - We never delete `live_participants` rows; we only set `left_at`.
 */
import { createHash } from 'node:crypto';
import { schema, type DbClient } from '@aurora/db';
import type { PresenceRegistry, PresenceRedis } from '@aurora/realtime-core';
import { buildEvent, metrics, type EventBus, type EventStore, type Logger } from '@aurora/shared';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';

export interface ReaperOptions {
  presenceTtlSeconds: number;
  /** Don't touch participants younger than this (gives a join the chance to finish). */
  participantStaleSeconds: number;
  /** Recording rows in queued/processing older than this get marked failed. */
  recordingStaleSeconds: number;
  /**
   * Webhook deliveries with status='pending' whose `next_attempt_at` is
   * older than this get re-flagged so the next fanout/retry pass picks
   * them up. Covers the case where a worker died between BullMQ queue
   * pop and webhook_deliveries.update.
   */
  stuckDeliverySeconds: number;
  /** Optional cap on rows touched per pass. Prevents long DB transactions. */
  maxBatch: number;
}

export const DEFAULT_REAPER_OPTIONS: ReaperOptions = {
  presenceTtlSeconds: 60,
  participantStaleSeconds: 90,
  recordingStaleSeconds: 2 * 60 * 60, // 2 hours
  stuckDeliverySeconds: 5 * 60, // 5 minutes overdue → re-enqueue
  maxBatch: 500,
};

export interface ReaperRunResult {
  staleConnections: number;
  orphansClosed: number;
  sessionsEnded: number;
  recordingsFailed: number;
  /** Stuck deliveries the reaper bumped back to "now" so they retry promptly. */
  stuckDeliveriesReset: number;
}

export interface ReaperDeps {
  db: DbClient;
  redis: PresenceRedis & { keys: (pattern: string) => Promise<string[]> };
  presence: PresenceRegistry;
  eventBus: EventBus;
  eventStore: EventStore;
  logger: Logger;
  /** Fixed-source actor id used for events the reaper synthesises. */
  actorId?: string;
}

const PRESENCE_KEY_PREFIX = 'aurora:presence:room:';

export async function runReaperOnce(
  deps: ReaperDeps,
  opts: ReaperOptions = DEFAULT_REAPER_OPTIONS,
): Promise<ReaperRunResult> {
  const log = deps.logger.child({ component: 'reaper' });
  const result: ReaperRunResult = {
    stuckDeliveriesReset: 0,
    staleConnections: 0,
    orphansClosed: 0,
    sessionsEnded: 0,
    recordingsFailed: 0,
  };

  // ---- 1. Stale presence sweep ----
  const presenceKeys = await deps.redis.keys(`${PRESENCE_KEY_PREFIX}*`);
  for (const key of presenceKeys) {
    const roomId = key.slice(PRESENCE_KEY_PREFIX.length);
    const evicted = await deps.presence.sweep(roomId);
    if (evicted.length > 0) {
      result.staleConnections += evicted.length;
      log.info({ roomId, evictedCount: evicted.length }, 'reaper.presence_swept');
    }
  }

  // ---- 2. Orphan participants ----
  // Pull a bounded batch of stale-looking rows.
  const cutoff = new Date(Date.now() - opts.participantStaleSeconds * 1000);
  const orphans = await deps.db
    .select({
      participantId: schema.liveParticipants.id,
      sessionId: schema.liveParticipants.sessionId,
      connectionId: schema.liveParticipants.connectionId,
      identity: schema.liveParticipants.identity,
      joinedAt: schema.liveParticipants.joinedAt,
      roomId: schema.liveSessions.roomId,
      projectId: schema.rooms.projectId,
    })
    .from(schema.liveParticipants)
    .innerJoin(schema.liveSessions, eq(schema.liveSessions.id, schema.liveParticipants.sessionId))
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.liveSessions.roomId))
    .where(
      and(isNull(schema.liveParticipants.leftAt), lt(schema.liveParticipants.joinedAt, cutoff)),
    )
    .limit(opts.maxBatch);

  for (const orphan of orphans) {
    // If the connection is still alive in Redis, skip — the API will close it.
    const alive = await deps.presence.listAlive(orphan.roomId);
    if (alive.includes(orphan.connectionId)) continue;

    // Idempotent close.
    const closed = await deps.db
      .update(schema.liveParticipants)
      .set({ leftAt: new Date() })
      .where(
        and(
          eq(schema.liveParticipants.id, orphan.participantId),
          isNull(schema.liveParticipants.leftAt),
        ),
      )
      .returning({ id: schema.liveParticipants.id });
    if (closed.length === 0) continue;

    const watchTimeMs = Math.max(0, Date.now() - orphan.joinedAt.getTime());
    const eventId = stableUuid(['viewer-left', orphan.sessionId, orphan.connectionId, 'reaper']);
    const event = buildEvent({
      type: 'viewer.left',
      version: 1,
      projectId: orphan.projectId,
      roomId: orphan.roomId,
      actorId: deps.actorId ?? 'reaper',
      correlationId: `reaper:${orphan.sessionId}`,
      eventId,
      payload: {
        sessionId: orphan.sessionId,
        identity: orphan.identity,
        connectionId: orphan.connectionId,
        watchTimeMs,
        reason: 'disconnected',
      },
    });
    const newlyPersisted = await deps.eventStore.persist(event);
    if (newlyPersisted) await deps.eventBus.publish(event);

    result.orphansClosed += 1;
    metrics.reaperOrphansRecoveredTotal.inc();
    log.info(
      {
        sessionId: orphan.sessionId,
        connectionId: orphan.connectionId,
        watchTimeMs,
        eventId,
      },
      'reaper.orphan_closed',
    );
  }

  // ---- 3. Empty sessions ----
  // Find sessions with NO active participants AND ended_at IS NULL.
  const stale = await deps.db.execute<{
    id: string;
    room_id: string;
    project_id: string;
    started_at: Date;
  }>(sql`
    select s.id, s.room_id, r.project_id, s.started_at
      from core.live_sessions s
      join core.rooms r on r.id = s.room_id
     where s.ended_at is null
       and not exists (
         select 1 from core.live_participants p
          where p.session_id = s.id and p.left_at is null
       )
     limit ${opts.maxBatch}
  `);

  // drizzle-orm/postgres-js returns rows as a regular array of records.
  for (const row of stale as unknown as Array<{
    id: string;
    room_id: string;
    project_id: string;
    started_at: Date;
  }>) {
    const updated = await deps.db
      .update(schema.liveSessions)
      .set({ endedAt: new Date() })
      .where(and(eq(schema.liveSessions.id, row.id), isNull(schema.liveSessions.endedAt)))
      .returning({ id: schema.liveSessions.id });
    if (updated.length === 0) continue;

    const durationMs = Math.max(0, Date.now() - new Date(row.started_at).getTime());
    const eventId = stableUuid(['live-ended', row.id, 'reaper']);
    const event = buildEvent({
      type: 'live.ended',
      version: 1,
      projectId: row.project_id,
      roomId: row.room_id,
      actorId: deps.actorId ?? 'reaper',
      correlationId: `reaper:${row.id}`,
      eventId,
      payload: { sessionId: row.id, durationMs, peakViewers: 0 },
    });
    const newlyPersisted = await deps.eventStore.persist(event);
    if (newlyPersisted) await deps.eventBus.publish(event);

    await deps.db
      .update(schema.rooms)
      .set({ status: 'ended' })
      .where(and(eq(schema.rooms.id, row.room_id), eq(schema.rooms.status, 'live')));

    result.sessionsEnded += 1;
    metrics.reaperSessionsClosedTotal.inc();
    metrics.sessionEndedTotal.inc({ reason: 'reaper' });
    log.info({ sessionId: row.id, durationMs, eventId }, 'reaper.session_ended');
  }

  // ---- 4. Stale recordings (queued/processing too long) ----
  // Recording rows that never got their terminal egress webhook get marked
  // failed after `recordingStaleSeconds`. The application can later replay
  // the egress via the admin API if needed.
  const recCutoff = new Date(Date.now() - opts.recordingStaleSeconds * 1000);
  const staleRecordings = await deps.db
    .select({
      id: schema.recordings.id,
      sessionId: schema.recordings.sessionId,
      roomId: schema.liveSessions.roomId,
      projectId: schema.rooms.projectId,
      egressId: schema.recordings.egressId,
      status: schema.recordings.status,
    })
    .from(schema.recordings)
    .innerJoin(schema.liveSessions, eq(schema.liveSessions.id, schema.recordings.sessionId))
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.liveSessions.roomId))
    .where(
      and(
        sql`${schema.recordings.status} IN ('queued','processing')`,
        lt(schema.recordings.createdAt, recCutoff),
      ),
    )
    .limit(opts.maxBatch);

  for (const r of staleRecordings) {
    const updated = await deps.db
      .update(schema.recordings)
      .set({
        status: 'failed',
        failureReason: `reaper_stale_${r.status}`,
        readyAt: new Date(),
      })
      .where(
        and(
          eq(schema.recordings.id, r.id),
          sql`${schema.recordings.status} IN ('queued','processing')`,
        ),
      )
      .returning({ id: schema.recordings.id });
    if (updated.length === 0) continue;

    const eventId = stableUuid(['recording-failed', r.id, 'reaper']);
    const event = buildEvent({
      type: 'recording.failed',
      version: 1,
      projectId: r.projectId,
      roomId: r.roomId,
      actorId: deps.actorId ?? 'reaper',
      eventId,
      payload: {
        sessionId: r.sessionId,
        egressId: r.egressId ?? 'unknown',
        error: `reaper_stale_${r.status}`,
      },
    });
    const newly = await deps.eventStore.persist(event);
    if (newly) await deps.eventBus.publish(event);
    result.recordingsFailed += 1;
    log.info({ recordingId: r.id, eventId }, 'reaper.recording_failed');
  }

  // ---- 5. Stuck webhook deliveries ----
  // Pending deliveries whose `next_attempt_at` is overdue by N minutes get
  // bumped to `now()` so the next worker pass picks them up. Covers the
  // case where a worker died between BullMQ pop and webhook_deliveries.update.
  const stuckCutoff = new Date(Date.now() - opts.stuckDeliverySeconds * 1000);
  const bumped = await deps.db.execute<{ id: string }>(sql`
    update core.webhook_deliveries
       set next_attempt_at = now(),
           updated_at      = now()
     where status = 'pending'
       and next_attempt_at is not null
       and next_attempt_at < ${stuckCutoff.toISOString()}
    returning id
  `);
  // drizzle-orm/postgres-js returns rows as a regular array of records.
  const bumpedRows = bumped as unknown as Array<{ id: string }>;
  result.stuckDeliveriesReset = bumpedRows.length;
  if (result.stuckDeliveriesReset > 0) {
    log.warn({ count: result.stuckDeliveriesReset }, 'reaper.stuck_deliveries_reset');
  }

  return result;
}

/**
 * Build a stable UUID v4-shaped string from arbitrary inputs. We need
 * deterministic event IDs so retries hit the unique constraint and dedupe.
 */
export function stableUuid(parts: string[]): string {
  const h = createHash('sha256').update(parts.join('|')).digest('hex');
  // RFC 4122 v4 layout: x.x.x.4x.[8|9|a|b]x.x
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
