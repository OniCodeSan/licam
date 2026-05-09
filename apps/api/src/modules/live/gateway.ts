/**
 * Socket.IO realtime gateway.
 *
 * One namespace `/realtime`. Clients connect with `auth: { token, roomId }`.
 *
 * Connect lifecycle (verified end-to-end against the requirements list):
 *   1. verifyWsConnection: signature + audience + exp + replay defense.
 *   2. INSERT into core.live_participants (sessionId, identity, connectionId, role).
 *      The (session_id, connection_id) uniq idx prevents double-register.
 *   3. PresenceRegistry.heartbeat → Redis ZADD (no Postgres write).
 *   4. socket.join(`room:<id>`) so broadcasts can target the room.
 *   5. Persist + publish viewer.joined event.
 *   6. Emit `connected` ack to the client.
 *
 * Disconnect lifecycle:
 *   1. PresenceRegistry.leave (Redis ZREM).
 *   2. UPDATE live_participants SET left_at = now() (idempotent on resend).
 *   3. Persist + publish viewer.left with reason.
 *   4. endSessionIfEmpty: if the room is now empty, close the live_session
 *      (we may revisit this later — a short grace period would be friendlier).
 *
 * Rate limit: per-socket ConnectionRateLimiter; applies to chat / reaction /
 * presence kinds. Phase 1 carries only `presence:heartbeat` from the client;
 * the limiter is wired so chat lands cleanly later.
 */
import type { Server as HttpServer } from 'node:http';
import { schema, type DbClient } from '@aurora/db';
import {
  ConnectionRateLimiter,
  PresenceRegistry,
  type PresenceRedis,
  verifyWsConnection,
  type VerifiedWsConnection,
} from '@aurora/realtime-core';
import {
  buildEvent,
  type EventBus,
  type EventStore,
  type IdempotencyStore,
  type Logger,
} from '@aurora/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { Server as IOServer, type Namespace, type Socket } from 'socket.io';
import { ensureActiveSession, endSessionIfEmpty } from './session-registry.js';

const NAMESPACE = '/realtime';
const PRESENCE_TTL_S = 30;
const HEARTBEAT_HINT_MS = 15_000;

interface SocketState {
  identity: string;
  projectId: string;
  roomId: string;
  sessionId: string;
  role: VerifiedWsConnection['role'];
  joinedAtMs: number;
  rateLimiter: ConnectionRateLimiter;
}

export interface MountGatewayOptions {
  http: HttpServer;
  db: DbClient;
  redis: PresenceRedis;
  eventBus: EventBus;
  eventStore: EventStore;
  idempotency: IdempotencyStore;
  jwtSecret: string;
  logger: Logger;
}

export interface RealtimeGateway {
  io: IOServer;
  ns: Namespace;
  shutdown: () => Promise<void>;
}

export function mountRealtimeGateway(opts: MountGatewayOptions): RealtimeGateway {
  const log = opts.logger.child({ component: 'realtime-gateway' });
  const presence = new PresenceRegistry(opts.redis, { ttlSeconds: PRESENCE_TTL_S });
  const state = new Map<string, SocketState>();

  const io = new IOServer(opts.http, {
    path: '/socket.io',
    serveClient: false,
    cors: { origin: true, credentials: true },
    // We expect short bursts of small messages; tighten the payload ceiling.
    maxHttpBufferSize: 64 * 1024,
  });

  const ns = io.of(NAMESPACE);

  // -- middleware: token verification + replay protection --
  ns.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ??
      (socket.handshake.query?.token as string | undefined);
    const roomId =
      (socket.handshake.auth?.roomId as string | undefined) ??
      (socket.handshake.query?.roomId as string | undefined);

    if (!token || !roomId) {
      return next(new Error('missing_token_or_room'));
    }

    verifyWsConnection(
      { token, expectedRoomId: roomId, connectionId: socket.id },
      {
        jwtSecret: opts.jwtSecret,
        idempotency: opts.idempotency,
        replayTtlSeconds: 60 * 10,
      },
    )
      .then((claims) => {
        // Stash on socket.data — Socket.IO's typed payload bag.
        (socket.data as { claims?: VerifiedWsConnection }).claims = claims;
        next();
      })
      .catch((err: Error) => {
        log.warn({ err: err.message, socketId: socket.id }, 'ws_auth_failed');
        next(new Error(err.message));
      });
  });

  // -- connection handler --
  ns.on('connection', (socket: Socket) => {
    const claims = (socket.data as { claims?: VerifiedWsConnection }).claims;
    if (!claims) {
      socket.disconnect(true);
      return;
    }

    void onConnect(socket, claims).catch((err: Error) => {
      log.error({ err, socketId: socket.id }, 'connection_setup_failed');
      socket.disconnect(true);
    });
  });

  async function onConnect(socket: Socket, claims: VerifiedWsConnection) {
    const correlationId = `ws-${socket.id}`;
    const childLog = log.child({
      socketId: socket.id,
      identity: claims.identity,
      roomId: claims.roomId,
      projectId: claims.projectId,
      correlationId,
    });
    childLog.info('ws_connected_start');

    const { session, created: sessionCreated } = await ensureActiveSession(opts.db, claims.roomId);

    // INSERT participant row. The uniq idx on (session_id, connection_id)
    // is the source of truth — if we get a 23505 it means this socket id
    // already registered (double-fired connection); we treat as no-op.
    try {
      await opts.db.insert(schema.liveParticipants).values({
        sessionId: session.id,
        identity: claims.identity,
        connectionId: socket.id,
        role: claims.role,
      });
    } catch (err) {
      if ((err as { code?: string }).code !== '23505') throw err;
      childLog.warn('participant_already_registered');
    }

    await presence.heartbeat(claims.roomId, socket.id);
    await socket.join(`room:${claims.roomId}`);

    const joinedEvent = buildEvent({
      type: 'viewer.joined',
      version: 1,
      projectId: claims.projectId,
      roomId: claims.roomId,
      actorId: claims.identity,
      correlationId,
      payload: {
        sessionId: session.id,
        identity: claims.identity,
        connectionId: socket.id,
      },
    });
    await opts.eventStore.persist(joinedEvent);
    await opts.eventBus.publish(joinedEvent);
    childLog.info({ eventId: joinedEvent.eventId, sessionCreated }, 'viewer.joined');

    state.set(socket.id, {
      identity: claims.identity,
      projectId: claims.projectId,
      roomId: claims.roomId,
      sessionId: session.id,
      role: claims.role,
      joinedAtMs: Date.now(),
      rateLimiter: new ConnectionRateLimiter(),
    });

    // Notify the client + room.
    socket.emit('connected', {
      sessionId: session.id,
      heartbeatMs: HEARTBEAT_HINT_MS,
    });
    socket.to(`room:${claims.roomId}`).emit('participant:joined', {
      identity: claims.identity,
      role: claims.role,
    });

    socket.on('presence:heartbeat', () => {
      const s = state.get(socket.id);
      if (!s) return;
      const r = s.rateLimiter.consume('presence');
      if (!r.allowed) {
        if (r.shouldKill) {
          childLog.warn({ violations: r.violations }, 'rate_limit_kill');
          socket.disconnect(true);
        }
        return;
      }
      void presence
        .heartbeat(s.roomId, socket.id)
        .catch((err: Error) => childLog.warn({ err }, 'heartbeat_failed'));
    });

    socket.on('disconnect', (reason) => {
      void onDisconnect(socket, reason).catch((err: Error) => {
        childLog.error({ err }, 'disconnect_handler_failed');
      });
    });
  }

  async function onDisconnect(socket: Socket, reason: string) {
    const s = state.get(socket.id);
    if (!s) return;
    state.delete(socket.id);

    const childLog = log.child({
      socketId: socket.id,
      identity: s.identity,
      roomId: s.roomId,
      sessionId: s.sessionId,
    });

    await presence.leave(s.roomId, socket.id).catch((err: Error) => {
      childLog.warn({ err }, 'presence_leave_failed');
    });

    // Idempotent left_at — if already set, the WHERE narrows it out.
    await opts.db
      .update(schema.liveParticipants)
      .set({ leftAt: new Date() })
      .where(
        and(
          eq(schema.liveParticipants.sessionId, s.sessionId),
          eq(schema.liveParticipants.connectionId, socket.id),
          isNull(schema.liveParticipants.leftAt),
        ),
      );

    const watchTimeMs = Date.now() - s.joinedAtMs;
    const wsReason = mapDisconnectReason(reason);

    const leftEvent = buildEvent({
      type: 'viewer.left',
      version: 1,
      projectId: s.projectId,
      roomId: s.roomId,
      actorId: s.identity,
      correlationId: `ws-${socket.id}`,
      payload: {
        sessionId: s.sessionId,
        identity: s.identity,
        connectionId: socket.id,
        watchTimeMs,
        reason: wsReason,
      },
    });
    await opts.eventStore.persist(leftEvent);
    await opts.eventBus.publish(leftEvent);
    childLog.info({ eventId: leftEvent.eventId, reason: wsReason, watchTimeMs }, 'viewer.left');

    socket.to(`room:${s.roomId}`).emit('participant:left', {
      identity: s.identity,
      reason: wsReason,
    });

    // Close the session if the room is now empty.
    const { ended } = await endSessionIfEmpty(opts.db, s.sessionId);
    if (ended) {
      const endedEvent = buildEvent({
        type: 'live.ended',
        version: 1,
        projectId: s.projectId,
        roomId: s.roomId,
        actorId: 'system',
        correlationId: `ws-${socket.id}`,
        payload: {
          sessionId: s.sessionId,
          durationMs: Date.now() - s.joinedAtMs,
          peakViewers: 0, // Phase 6 analytics will compute this from event_log.
        },
      });
      await opts.eventStore.persist(endedEvent);
      await opts.eventBus.publish(endedEvent);
      childLog.info({ eventId: endedEvent.eventId }, 'live.ended');

      // Reset room status to 'ended'.
      await opts.db
        .update(schema.rooms)
        .set({ status: 'ended' })
        .where(and(eq(schema.rooms.id, s.roomId), eq(schema.rooms.status, 'live')));
    }
  }

  return {
    io,
    ns,
    shutdown: async () => {
      await io.close();
    },
  };
}

function mapDisconnectReason(reason: string): 'left' | 'disconnected' | 'kicked' {
  // Socket.IO disconnect reasons: client/server initiated, transport close, etc.
  if (reason === 'client namespace disconnect' || reason === 'server namespace disconnect') {
    return 'left';
  }
  if (reason === 'server side disconnect') return 'kicked';
  return 'disconnected';
}
