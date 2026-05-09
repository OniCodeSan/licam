/**
 * /v1/admin/* — operator console API.
 *
 * Authenticated by `X-Admin-Key`. Read-only inspection + a few targeted
 * write actions (force-close room, replay event). NOT for end customers.
 */
import { schema } from '@aurora/db';
import { buildEvent, NotFoundError, parseEvent } from '@aurora/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const ACTIVE_STATUSES = ['live', 'scheduled'] as const;

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---- GET /v1/admin/rooms ----
  app.get(
    '/rooms',
    {
      preHandler: app.requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'List rooms (active by default).',
        querystring: z.object({
          status: z.enum(['draft', 'scheduled', 'live', 'ended', 'archived']).optional(),
          limit: z.coerce.number().int().min(1).max(500).default(100),
        }),
        response: { 200: z.array(z.any()) },
      },
    },
    async (req) => {
      const status = req.query.status;
      const rows = await app.db
        .select()
        .from(schema.rooms)
        .where(
          status
            ? eq(schema.rooms.status, status)
            : sql`${schema.rooms.status} = ANY(ARRAY[${sql.raw(
                ACTIVE_STATUSES.map((s) => `'${s}'`).join(','),
              )}]::text[])`,
        )
        .orderBy(desc(schema.rooms.createdAt))
        .limit(req.query.limit);
      return rows;
    },
  );

  // ---- GET /v1/admin/rooms/:id ----
  app.get(
    '/rooms/:id',
    {
      preHandler: app.requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Inspect a room (room + active session + participants + recent recordings).',
        params: z.object({ id: z.string().uuid() }),
        response: { 200: z.any(), 404: z.any() },
      },
    },
    async (req) => {
      const [room] = await app.db
        .select()
        .from(schema.rooms)
        .where(eq(schema.rooms.id, req.params.id))
        .limit(1);
      if (!room) throw new NotFoundError('room_not_found');

      const [activeSession] = await app.db
        .select()
        .from(schema.liveSessions)
        .where(and(eq(schema.liveSessions.roomId, room.id), isNull(schema.liveSessions.endedAt)))
        .orderBy(desc(schema.liveSessions.startedAt))
        .limit(1);

      const participants = activeSession
        ? await app.db
            .select()
            .from(schema.liveParticipants)
            .where(
              and(
                eq(schema.liveParticipants.sessionId, activeSession.id),
                isNull(schema.liveParticipants.leftAt),
              ),
            )
        : [];

      const recordings = activeSession
        ? await app.db
            .select()
            .from(schema.recordings)
            .where(eq(schema.recordings.sessionId, activeSession.id))
            .orderBy(desc(schema.recordings.createdAt))
        : [];

      const presenceCount = await app.redis.zcard(`aurora:presence:room:${room.id}`);

      return { room, activeSession, participants, presenceCount, recordings };
    },
  );

  // ---- POST /v1/admin/rooms/:id/close ----
  app.post(
    '/rooms/:id/close',
    {
      preHandler: app.requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Force-close a room: end the active session, mark room ended.',
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ reason: z.string().optional() }).optional(),
        response: { 200: z.any() },
      },
    },
    async (req) => {
      const [room] = await app.db
        .select()
        .from(schema.rooms)
        .where(eq(schema.rooms.id, req.params.id))
        .limit(1);
      if (!room) throw new NotFoundError('room_not_found');

      // End any active session.
      const [active] = await app.db
        .select({ id: schema.liveSessions.id, startedAt: schema.liveSessions.startedAt })
        .from(schema.liveSessions)
        .where(and(eq(schema.liveSessions.roomId, room.id), isNull(schema.liveSessions.endedAt)))
        .limit(1);

      let sessionId: string | null = null;
      if (active) {
        const [closed] = await app.db
          .update(schema.liveSessions)
          .set({ endedAt: new Date() })
          .where(and(eq(schema.liveSessions.id, active.id), isNull(schema.liveSessions.endedAt)))
          .returning({ id: schema.liveSessions.id });
        if (closed) {
          sessionId = closed.id;
          const event = buildEvent({
            type: 'live.ended',
            version: 1,
            projectId: room.projectId,
            roomId: room.id,
            actorId: 'admin',
            payload: {
              sessionId: closed.id,
              durationMs: Date.now() - active.startedAt.getTime(),
              peakViewers: 0,
            },
          });
          await app.eventStore.persist(event);
          await app.eventBus.publish(event);
        }
      }

      await app.db
        .update(schema.rooms)
        .set({ status: 'ended' })
        .where(and(eq(schema.rooms.id, room.id), eq(schema.rooms.status, 'live')));

      // Best-effort: disconnect every socket in the room.
      // (The disconnect handler emits viewer.left / closes participant rows.)
      // This relies on the gateway being mounted on the same process; in
      // multi-node we iterate via the Redis adapter's namespace fan-out.
      // For now, soft-close: the reaper will reclaim stragglers.
      return { ok: true, sessionId };
    },
  );

  // ---- POST /v1/admin/events/:id/replay ----
  app.post(
    '/events/:id/replay',
    {
      preHandler: app.requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Re-publish a stored event onto the bus (drives webhook re-delivery).',
        params: z.object({ id: z.string().uuid() }),
        response: { 200: z.any(), 404: z.any() },
      },
    },
    async (req) => {
      const [row] = await app.db
        .select()
        .from(schema.eventLog)
        .where(eq(schema.eventLog.eventId, req.params.id))
        .limit(1);
      if (!row) throw new NotFoundError('event_not_found');

      const wire = {
        eventId: row.eventId,
        version: row.version,
        type: row.type,
        occurredAt: row.occurredAt.toISOString(),
        projectId: row.projectId,
        roomId: row.roomId ?? undefined,
        actorId: row.actorId ?? undefined,
        correlationId: row.correlationId ?? undefined,
        payload: row.payload,
      };
      const ev = parseEvent(wire);
      // Republish — webhooks workers see the same eventId; per-endpoint
      // unique idx blocks a duplicate delivery row from landing. Use the
      // /v1/admin/deliveries/:id/retry endpoint to force a *fresh* delivery.
      const id = await app.eventBus.publish(ev);
      return { ok: true, streamId: id };
    },
  );

  // ---- POST /v1/admin/deliveries/:id/retry ----
  app.post(
    '/deliveries/:id/retry',
    {
      preHandler: app.requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Reset a webhook delivery to pending so the worker retries immediately.',
        params: z.object({ id: z.string().uuid() }),
        response: { 200: z.any(), 404: z.any() },
      },
    },
    async (req) => {
      const [updated] = await app.db
        .update(schema.webhookDeliveries)
        .set({
          status: 'pending',
          nextAttemptAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.webhookDeliveries.id, req.params.id))
        .returning({ id: schema.webhookDeliveries.id });
      if (!updated) throw new NotFoundError('delivery_not_found');
      // Push a fresh BullMQ job; the worker picks it up.
      // Note: this admin endpoint just flips the row — the dedicated
      // retry-scan worker (or fanout consumer) will enqueue. For an
      // immediate path, a future iteration calls Queue.add() directly here.
      return { id: updated.id, status: 'pending' };
    },
  );

  // ---- GET /v1/admin/queues ----
  app.get(
    '/queues',
    {
      preHandler: app.requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Queue + delivery health snapshot.',
        response: { 200: z.any() },
      },
    },
    async () => {
      const streamLen = await app.redis.xlen('aurora:bus:domain').catch(() => 0);
      const groups = (await app.redis
        .xinfo('GROUPS', 'aurora:bus:domain')
        .catch(() => [])) as unknown[];

      const [pending] = await app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.webhookDeliveries)
        .where(eq(schema.webhookDeliveries.status, 'pending'));
      const [dlq] = await app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.webhookDeliveries)
        .where(eq(schema.webhookDeliveries.status, 'dlq'));
      const [failedRecent] = await app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.webhookDeliveries)
        .where(eq(schema.webhookDeliveries.status, 'failed'));

      return {
        bus: { streamKey: 'aurora:bus:domain', length: streamLen, groups },
        webhookDeliveries: {
          pending: Number(pending?.count ?? 0),
          dlq: Number(dlq?.count ?? 0),
          failed: Number(failedRecent?.count ?? 0),
        },
      };
    },
  );

  // ---- GET /v1/admin/health ----
  app.get(
    '/health',
    {
      preHandler: app.requireAdmin,
      schema: {
        tags: ['admin'],
        summary: 'Extended health snapshot (DB, Redis, room counts).',
        response: { 200: z.any() },
      },
    },
    async () => {
      const [{ count: roomCount } = { count: 0 }] = await app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.rooms)
        .where(eq(schema.rooms.status, 'live'));
      const [{ count: sessionCount } = { count: 0 }] = await app.db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.liveSessions)
        .where(isNull(schema.liveSessions.endedAt));
      const presenceKeys = await app.redis.keys('aurora:presence:room:*');
      return {
        liveRooms: Number(roomCount),
        activeSessions: Number(sessionCount),
        presenceKeys: presenceKeys.length,
      };
    },
  );
};
