/**
 * /v1/rooms/:roomId/join-token — mints both the embed JWT (for our WS gateway)
 * and the LiveKit JWT (for media). Customers' backends call this to hand a
 * single payload to the browser SDK.
 */
import { signEmbedToken } from '@aurora/auth-core';
import { schema } from '@aurora/db';
import { buildEvent, ForbiddenError, NotFoundError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { mintLiveKitToken } from './livekit.js';
import { ensureActiveSession } from './session-registry.js';

const role = z.enum(['host', 'co_host', 'viewer', 'moderator']);

const joinTokenResponse = z.object({
  embedToken: z.string(),
  embedExpiresIn: z.number().int().positive(),
  livekitUrl: z.string(),
  livekitToken: z.string(),
  livekitRoom: z.string(),
  roomId: z.string().uuid(),
  sessionId: z.string().uuid(),
  identity: z.string(),
  role,
});

export const liveRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---- POST /v1/rooms/:roomId/join-token ----
  app.post(
    '/:roomId/join-token',
    {
      preHandler: app.requireApiKey,
      schema: {
        tags: ['live'],
        summary: 'Mint embed + LiveKit tokens for a participant.',
        security: [{ apiKey: [] }],
        params: z.object({ roomId: z.string().uuid() }),
        body: z.object({
          identity: z.string().min(1).max(120),
          role: role.default('viewer'),
          // Capped at 5 minutes per the auth-token-flows doc.
          ttlSeconds: z.number().int().min(60).max(300).default(300),
        }),
        response: { 200: joinTokenResponse, 403: z.any(), 404: z.any() },
      },
    },
    async (req) => {
      const apiKey = req.apiKey!;
      req.requireScope('live:write');

      const [room] = await app.db
        .select({
          id: schema.rooms.id,
          projectId: schema.rooms.projectId,
          status: schema.rooms.status,
          visibility: schema.rooms.visibility,
        })
        .from(schema.rooms)
        .where(eq(schema.rooms.id, req.params.roomId))
        .limit(1);
      if (!room) throw new NotFoundError('room_not_found');
      if (room.projectId !== apiKey.projectId) throw new ForbiddenError('wrong_project');
      if (room.status === 'archived' || room.status === 'ended') {
        throw new ForbiddenError(`room_${room.status}`);
      }

      // Auto-promote draft → live the first time a join-token is requested
      // (the customer is already authoring, so this matches intent). The
      // status mutation is idempotent.
      if (room.status === 'draft' || room.status === 'scheduled') {
        await app.db
          .update(schema.rooms)
          .set({ status: 'live' })
          .where(and(eq(schema.rooms.id, room.id), eq(schema.rooms.status, room.status)));
      }

      const { session, created } = await ensureActiveSession(app.db, room.id);

      // Emit live.started exactly once — only when ensureActiveSession created the row.
      if (created) {
        const startedEvent = buildEvent({
          type: 'live.started',
          version: 1,
          projectId: apiKey.projectId,
          roomId: room.id,
          actorId: `apikey:${apiKey.id}`,
          correlationId: req.id,
          payload: { sessionId: session.id, livekitRoom: session.livekitRoom },
        });
        await app.eventStore.persist(startedEvent);
        await app.eventBus.publish(startedEvent);
        req.log.info({ roomId: room.id, sessionId: session.id }, 'live.started');
      }

      const ttl = req.body.ttlSeconds;

      const embedToken = await signEmbedToken(
        {
          sub: req.body.identity,
          projectId: apiKey.projectId,
          roomId: room.id,
          role: req.body.role,
          aud: `room:${room.id}`,
        },
        { secret: app.env.JWT_SECRET, ttl, audience: `room:${room.id}` },
      );

      const minted = await mintLiveKitToken({
        apiKey: app.env.LIVEKIT_API_KEY,
        apiSecret: app.env.LIVEKIT_API_SECRET,
        roomId: room.id,
        identity: req.body.identity,
        role: req.body.role,
        ttlSeconds: ttl,
      });

      return {
        embedToken,
        embedExpiresIn: ttl,
        livekitUrl: app.env.LIVEKIT_URL,
        livekitToken: minted.token,
        livekitRoom: minted.livekitRoom,
        roomId: room.id,
        sessionId: session.id,
        identity: req.body.identity,
        role: req.body.role,
      };
    },
  );
};
