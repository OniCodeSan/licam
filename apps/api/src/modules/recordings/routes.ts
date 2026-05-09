/**
 * /v1/recordings — recording control + read API.
 *
 * Auth: API key. Scopes:
 *   recordings:write — start / stop
 *   recordings:read  — list / get / signed URL
 */
import { schema } from '@aurora/db';
import { ForbiddenError, NotFoundError } from '@aurora/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { objectKeyFromUrl } from './storage.js';

const recordingShape = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  status: z.enum(['queued', 'processing', 'ready', 'failed']),
  storageUrl: z.string().nullable(),
  durationMs: z.number().nullable(),
  sizeBytes: z.number().nullable(),
  egressId: z.string().nullable(),
  failureReason: z.string().nullable(),
  metadata: z.record(z.unknown()),
  createdAt: z.string(),
  readyAt: z.string().nullable(),
});

const startBody = z.object({
  sessionId: z.string().uuid(),
  /** Idempotency key — required so retries collapse to one egress. */
  clientEgressId: z.string().min(1).max(120),
  metadata: z.record(z.unknown()).optional(),
});

const playbackResponse = z.object({
  url: z.string().url(),
  expiresAtMs: z.number().int(),
});

export const recordingsRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---- POST /v1/recordings ----
  app.post(
    '/',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['recordings'],
        summary: 'Start a recording for a live session.',
        security: [{ apiKey: [] }],
        body: startBody,
        response: { 200: recordingShape, 404: z.any(), 409: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('recordings:write');

      // Verify the session belongs to the caller's project.
      await assertSessionInProject(app, req.body.sessionId, apiKey.projectId);

      return app.recordingService.start({
        sessionId: req.body.sessionId,
        clientEgressId: req.body.clientEgressId,
        metadata: req.body.metadata,
      });
    },
  );

  // ---- POST /v1/recordings/:id/stop ----
  app.post(
    '/:id/stop',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['recordings'],
        summary: 'Stop a running recording.',
        security: [{ apiKey: [] }],
        params: z.object({ id: z.string().uuid() }),
        response: { 200: z.object({ stopped: z.boolean() }), 404: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('recordings:write');
      await assertRecordingInProject(app, req.params.id, apiKey.projectId);
      await app.recordingService.stop(req.params.id);
      return { stopped: true };
    },
  );

  // ---- GET /v1/recordings/:id ----
  app.get(
    '/:id',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['recordings'],
        summary: 'Read a recording.',
        security: [{ apiKey: [] }],
        params: z.object({ id: z.string().uuid() }),
        response: { 200: recordingShape, 404: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('recordings:read');
      const row = await assertRecordingInProject(app, req.params.id, apiKey.projectId);
      return serialize(row);
    },
  );

  // ---- GET /v1/recordings/:id/playback ----
  app.get(
    '/:id/playback',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['recordings'],
        summary: 'Mint a signed playback URL.',
        security: [{ apiKey: [] }],
        params: z.object({ id: z.string().uuid() }),
        querystring: z.object({
          expiresIn: z.coerce.number().int().min(60).max(86_400).default(3600),
        }),
        response: { 200: playbackResponse, 404: z.any(), 409: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('recordings:read');
      const row = await assertRecordingInProject(app, req.params.id, apiKey.projectId);
      if (row.status !== 'ready' || !row.storageUrl) {
        throw new NotFoundError('recording_not_ready');
      }
      const key = objectKeyFromUrl(row.storageUrl, app.storage.bucket());
      const url = await app.storage.signedPlaybackUrl(key, { expiresIn: req.query.expiresIn });
      return { url, expiresAtMs: Date.now() + req.query.expiresIn * 1000 };
    },
  );

  // ---- GET /v1/sessions/:sessionId/recordings ----
  app.get(
    '/by-session/:sessionId',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['recordings'],
        summary: 'List recordings for a session.',
        security: [{ apiKey: [] }],
        params: z.object({ sessionId: z.string().uuid() }),
        response: { 200: z.array(recordingShape) },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('recordings:read');
      await assertSessionInProject(app, req.params.sessionId, apiKey.projectId);
      const rows = await app.db
        .select()
        .from(schema.recordings)
        .where(eq(schema.recordings.sessionId, req.params.sessionId))
        .orderBy(desc(schema.recordings.createdAt));
      return rows.map(serialize);
    },
  );
};

async function assertSessionInProject(
  app: FastifyInstance,
  sessionId: string,
  projectId: string,
): Promise<void> {
  const [row] = await app.db
    .select({ id: schema.liveSessions.id })
    .from(schema.liveSessions)
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.liveSessions.roomId))
    .where(and(eq(schema.liveSessions.id, sessionId), eq(schema.rooms.projectId, projectId)))
    .limit(1);
  if (!row) throw new ForbiddenError('session_not_in_project');
}

async function assertRecordingInProject(
  app: FastifyInstance,
  recordingId: string,
  projectId: string,
) {
  const [row] = await app.db
    .select({
      r: schema.recordings,
    })
    .from(schema.recordings)
    .innerJoin(schema.liveSessions, eq(schema.liveSessions.id, schema.recordings.sessionId))
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.liveSessions.roomId))
    .where(and(eq(schema.recordings.id, recordingId), eq(schema.rooms.projectId, projectId)))
    .limit(1);
  if (!row) throw new NotFoundError('recording_not_found');
  return row.r;
}

function serialize(row: typeof schema.recordings.$inferSelect) {
  return {
    id: row.id,
    sessionId: row.sessionId,
    status: row.status as 'queued' | 'processing' | 'ready' | 'failed',
    storageUrl: row.storageUrl,
    durationMs: row.durationMs,
    sizeBytes: row.sizeBytes,
    egressId: row.egressId,
    failureReason: row.failureReason,
    metadata: row.metadata as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
    readyAt: row.readyAt ? row.readyAt.toISOString() : null,
  };
}
