/**
 * /v1/rooms — room CRUD for backend integrations.
 * API-key authenticated. Project scope is implicit in the API key.
 *
 * Emits `room.created` / `room.updated` events for every mutation.
 */
import { schema } from '@aurora/db';
import { buildEvent, ConflictError, NotFoundError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const visibility = z.enum(['public', 'unlisted', 'private', 'premium']);
const status = z.enum(['draft', 'scheduled', 'live', 'ended', 'archived']);

const roomShape = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  externalId: z.string().nullable(),
  visibility,
  status,
  scheduledAt: z.string().nullable(),
  metadata: z.record(z.unknown()),
  accessRules: z.record(z.unknown()),
  createdAt: z.string(),
});

export const roomsRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---- POST /v1/rooms ----
  app.post(
    '/',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['rooms'],
        summary: 'Create a room.',
        security: [{ apiKey: [] }],
        body: z.object({
          externalId: z.string().min(1).max(120).optional(),
          visibility: visibility.default('public'),
          scheduledAt: z.string().datetime({ offset: true }).optional(),
          metadata: z.record(z.unknown()).default({}),
          accessRules: z.record(z.unknown()).default({}),
        }),
        response: { 200: roomShape, 409: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('rooms:write');

      try {
        const [row] = await app.db
          .insert(schema.rooms)
          .values({
            projectId: apiKey.projectId,
            externalId: req.body.externalId,
            visibility: req.body.visibility,
            status: req.body.scheduledAt ? 'scheduled' : 'draft',
            scheduledAt: req.body.scheduledAt ? new Date(req.body.scheduledAt) : undefined,
            metadata: req.body.metadata,
            accessRules: req.body.accessRules,
          })
          .returning();
        const out = serialize(row!);

        const event = buildEvent({
          type: 'room.created',
          version: 1,
          projectId: apiKey.projectId,
          roomId: out.id,
          actorId: `apikey:${apiKey.id}`,
          correlationId: req.id,
          payload: { visibility: req.body.visibility, externalId: req.body.externalId },
        });
        await app.eventStore.persist(event);
        await app.eventBus.publish(event);
        req.log.info({ roomId: out.id, eventId: event.eventId }, 'room.created');

        return out;
      } catch (err) {
        // Postgres uniqueness on (project_id, external_id) where external_id is set.
        if ((err as { code?: string }).code === '23505') {
          throw new ConflictError('external_id_taken');
        }
        throw err;
      }
    },
  );

  // ---- GET /v1/rooms/:id ----
  app.get(
    '/:id',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['rooms'],
        summary: 'Read one room (must belong to the API key’s project).',
        security: [{ apiKey: [] }],
        params: z.object({ id: z.string().uuid() }),
        response: { 200: roomShape, 404: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('rooms:read');
      const [row] = await app.db
        .select()
        .from(schema.rooms)
        .where(
          and(eq(schema.rooms.id, req.params.id), eq(schema.rooms.projectId, apiKey.projectId)),
        )
        .limit(1);
      if (!row) throw new NotFoundError('room_not_found');
      return serialize(row);
    },
  );

  // ---- PATCH /v1/rooms/:id ----
  app.patch(
    '/:id',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['rooms'],
        summary: 'Update room metadata or schedule.',
        security: [{ apiKey: [] }],
        params: z.object({ id: z.string().uuid() }),
        body: z.object({
          visibility: visibility.optional(),
          scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
          metadata: z.record(z.unknown()).optional(),
          accessRules: z.record(z.unknown()).optional(),
        }),
        response: { 200: roomShape, 404: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('rooms:write');

      const updates: Partial<typeof schema.rooms.$inferInsert> = {};
      if (req.body.visibility !== undefined) updates.visibility = req.body.visibility;
      if (req.body.scheduledAt !== undefined) {
        updates.scheduledAt = req.body.scheduledAt ? new Date(req.body.scheduledAt) : null;
      }
      if (req.body.metadata !== undefined) updates.metadata = req.body.metadata;
      if (req.body.accessRules !== undefined) updates.accessRules = req.body.accessRules;

      const [row] = await app.db
        .update(schema.rooms)
        .set(updates)
        .where(
          and(eq(schema.rooms.id, req.params.id), eq(schema.rooms.projectId, apiKey.projectId)),
        )
        .returning();
      if (!row) throw new NotFoundError('room_not_found');
      const out = serialize(row);

      const event = buildEvent({
        type: 'room.updated',
        version: 1,
        projectId: apiKey.projectId,
        roomId: out.id,
        actorId: `apikey:${apiKey.id}`,
        correlationId: req.id,
        payload: {
          visibility: req.body.visibility,
        },
      });
      await app.eventStore.persist(event);
      await app.eventBus.publish(event);
      req.log.info({ roomId: out.id, eventId: event.eventId }, 'room.updated');

      return out;
    },
  );
};

function serialize(row: typeof schema.rooms.$inferSelect) {
  return {
    id: row.id,
    projectId: row.projectId,
    externalId: row.externalId,
    visibility: row.visibility as 'public' | 'unlisted' | 'private' | 'premium',
    status: row.status as 'draft' | 'scheduled' | 'live' | 'ended' | 'archived',
    scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
    metadata: row.metadata as Record<string, unknown>,
    accessRules: row.accessRules as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  };
}
