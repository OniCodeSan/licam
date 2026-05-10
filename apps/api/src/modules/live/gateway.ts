/**
 * Socket.IO realtime gateway.
 *
 * Inbound events the gateway accepts:
 *   - presence:heartbeat
 *   - chat:send             { clientMessageId, body, metadata? }   ack: { ok, messageId, … }
 *   - reaction:send         { kind }
 *   - moderation:mute       { targetIdentity, reason? }            ack: { ok }
 *   - moderation:hide       { messageId, reason? }                 ack: { ok }
 *   - moderation:kick       { targetIdentity, reason? }            ack: { ok, kicked }
 *
 * Outbound events the gateway emits:
 *   - connected             { sessionId, heartbeatMs }
 *   - room:snapshot         { v, participants, recentMessages }    (fired once per (re)connect)
 *   - participant:joined    { identity, role }
 *   - participant:left      { identity, reason }
 *   - chat:new              { messageId, identity, body, metadata, createdAt }
 *   - chat:hidden           { messageId, actor }
 *   - reaction:burst        { counts }
 *   - user:muted            { identity, actor, reason? }
 *
 * Cross-node: Socket.IO Redis adapter keeps room:* broadcasts coherent
 * across replicas.
 */
import type { Server as HttpServer } from 'node:http';
import { schema, type DbClient } from '@aurora/db';
import {
  ConnectionRateLimiter,
  PresenceRegistry,
  verifyWsConnection,
  type VerifiedWsConnection,
} from '@aurora/realtime-core';
import {
  AuroraError,
  buildEvent,
  metrics,
  serializeError,
  timeRedisOp,
  type EventBus,
  type EventStore,
  type IdempotencyStore,
  type Logger,
} from '@aurora/shared';
import { createAdapter } from '@socket.io/redis-adapter';
import { and, eq, isNull } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { Server as IOServer, type Namespace, type Socket } from 'socket.io';
import { persistChatMessage } from './chat-service.js';
import {
  hideMessage,
  kickParticipant,
  muteParticipant,
  type ModerationDeps,
} from './moderation-service.js';
import { RoomReactionBatcher } from './reaction-batcher.js';
import { ensureActiveSession, endSessionIfEmpty } from './session-registry.js';
import { buildRoomSnapshot } from './snapshot.js';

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
  redis: Redis;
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

  // roomId → projectId, populated on connect. Never cleaned: small footprint
  // and lets the reaction batcher resolve project scope after a room empties.
  const roomProjects = new Map<string, string>();

  const io = new IOServer(opts.http, {
    path: '/socket.io',
    serveClient: false,
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 64 * 1024,
  });

  const subRedis = opts.redis.duplicate();
  io.adapter(createAdapter(opts.redis, subRedis));
  log.info('socketio_redis_adapter_enabled');

  const ns = io.of(NAMESPACE);

  const reactionBatcher = new RoomReactionBatcher(
    {
      db: opts.db,
      ns,
      eventBus: opts.eventBus,
      eventStore: opts.eventStore,
      logger: log,
      resolveProjectId: (roomId) => roomProjects.get(roomId),
    },
    {},
  );

  const moderationDeps: ModerationDeps = {
    db: opts.db,
    ns,
    eventBus: opts.eventBus,
    eventStore: opts.eventStore,
    resolveProjectId: (roomId) => roomProjects.get(roomId),
  };

  // -- middleware: token verification + replay protection --
  ns.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ??
      (socket.handshake.query?.token as string | undefined);
    const roomId =
      (socket.handshake.auth?.roomId as string | undefined) ??
      (socket.handshake.query?.roomId as string | undefined);

    if (!token || !roomId) {
      metrics.wsConnectTotal.inc({ result: 'fail', reason: 'missing_params' });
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
        (socket.data as { claims?: VerifiedWsConnection }).claims = claims;
        next();
      })
      .catch((err: Error) => {
        metrics.wsConnectTotal.inc({ result: 'fail', reason: err.message || 'auth_error' });
        log.warn({ err: err.message, socketId: socket.id }, 'ws_auth_failed');
        next(new Error(err.message));
      });
  });

  ns.on('connection', (socket: Socket) => {
    const claims = (socket.data as { claims?: VerifiedWsConnection }).claims;
    if (!claims) {
      socket.disconnect(true);
      return;
    }

    void onConnect(socket, claims).catch((err: Error) => {
      metrics.wsConnectTotal.inc({ result: 'fail', reason: 'setup_error' });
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
    if (sessionCreated) metrics.sessionStartedTotal.inc();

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

    const stopHb = timeRedisOp('zadd');
    try {
      await presence.heartbeat(claims.roomId, socket.id);
    } finally {
      stopHb();
    }
    await socket.join(`room:${claims.roomId}`);
    roomProjects.set(claims.roomId, claims.projectId);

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

    metrics.wsConnectTotal.inc({ result: 'ok', reason: 'ok' });
    metrics.wsConnectionsActive.inc();
    metrics.roomParticipants.inc({ roomId: claims.roomId });
    // Cross-process counter the api's /system/runtime + dashboard read.
    void opts.redis.incr('aurora:ws:active').catch(() => {});

    socket.emit('connected', {
      sessionId: session.id,
      heartbeatMs: HEARTBEAT_HINT_MS,
    });
    socket.to(`room:${claims.roomId}`).emit('participant:joined', {
      identity: claims.identity,
      role: claims.role,
    });

    // Snapshot — sent once per (re)connect so the client can populate state
    // without replaying history.
    try {
      const snapshot = await buildRoomSnapshot(opts.db, session.id, claims.roomId);
      socket.emit('room:snapshot', snapshot);
    } catch (err) {
      childLog.warn({ err }, 'snapshot_build_failed');
    }

    // ---------- INBOUND HANDLERS ----------
    socket.on('presence:heartbeat', () => onHeartbeat(socket));
    socket.on(
      'chat:send',
      (
        payload: { clientMessageId?: string; body?: string; metadata?: Record<string, unknown> },
        ack?: (resp: unknown) => void,
      ) => {
        void onChatSend(socket, payload, ack).catch((err: Error) => {
          childLog.error({ err }, 'chat_send_failed');
          if (ack) ack({ ok: false, error: serializeError(err) });
        });
      },
    );
    socket.on('reaction:send', (payload: { kind?: string }) => onReactionSend(socket, payload));
    socket.on(
      'moderation:mute',
      (payload: { targetIdentity?: string; reason?: string }, ack?: (resp: unknown) => void) => {
        void onMute(socket, payload, ack).catch((err: Error) => {
          if (ack) ack({ ok: false, error: serializeError(err) });
        });
      },
    );
    socket.on(
      'moderation:hide',
      (payload: { messageId?: string; reason?: string }, ack?: (resp: unknown) => void) => {
        void onHide(socket, payload, ack).catch((err: Error) => {
          if (ack) ack({ ok: false, error: serializeError(err) });
        });
      },
    );
    socket.on(
      'moderation:kick',
      (payload: { targetIdentity?: string; reason?: string }, ack?: (resp: unknown) => void) => {
        void onKick(socket, payload, ack).catch((err: Error) => {
          if (ack) ack({ ok: false, error: serializeError(err) });
        });
      },
    );
    socket.on('disconnect', (reason) => {
      void onDisconnect(socket, reason).catch((err: Error) => {
        childLog.error({ err }, 'disconnect_handler_failed');
      });
    });
  }

  // ---------- HEARTBEAT ----------
  function onHeartbeat(socket: Socket) {
    const s = state.get(socket.id);
    if (!s) return;
    const r = s.rateLimiter.consume('presence');
    if (!r.allowed) {
      metrics.wsRateLimitDropTotal.inc({ kind: 'presence' });
      if (r.shouldKill) {
        metrics.wsKilledByLimiterTotal.inc();
        log.warn({ socketId: socket.id, violations: r.violations }, 'rate_limit_kill');
        socket.disconnect(true);
      }
      return;
    }
    const stop = timeRedisOp('zadd');
    void presence
      .heartbeat(s.roomId, socket.id)
      .catch((err: Error) => log.warn({ err, socketId: socket.id }, 'heartbeat_failed'))
      .finally(stop);
  }

  // ---------- CHAT ----------
  async function onChatSend(
    socket: Socket,
    payload: { clientMessageId?: string; body?: string; metadata?: Record<string, unknown> },
    ack?: (resp: unknown) => void,
  ) {
    const s = state.get(socket.id);
    if (!s) {
      ack?.({ ok: false, error: { error: 'no_state' } });
      return;
    }
    const r = s.rateLimiter.consume('chat');
    if (!r.allowed) {
      metrics.wsRateLimitDropTotal.inc({ kind: 'chat' });
      if (r.shouldKill) socket.disconnect(true);
      ack?.({ ok: false, error: { error: 'rate_limited' } });
      return;
    }
    if (!payload.clientMessageId || !payload.body) {
      ack?.({ ok: false, error: { error: 'missing_fields' } });
      return;
    }

    const result = await persistChatMessage(opts.db, {
      roomId: s.roomId,
      sessionId: s.sessionId,
      identity: s.identity,
      body: payload.body,
      metadata: payload.metadata,
      clientMessageId: payload.clientMessageId,
    });

    // Only emit an event + broadcast for newly inserted rows. Replays of
    // the same clientMessageId already hit the broadcast path the first time.
    if (result.newlyInserted) {
      const event = buildEvent({
        type: 'message.sent',
        version: 1,
        projectId: s.projectId,
        roomId: s.roomId,
        actorId: s.identity,
        correlationId: `ws-${socket.id}`,
        payload: {
          messageId: result.messageId,
          identity: s.identity,
          body: result.body,
          metadata: result.metadata,
        },
      });
      await opts.eventStore.persist(event);
      await opts.eventBus.publish(event);

      ns.to(`room:${s.roomId}`).emit('chat:new', {
        messageId: result.messageId,
        identity: s.identity,
        body: result.body,
        metadata: result.metadata,
        createdAt: result.createdAt,
      });
    }

    ack?.({
      ok: true,
      clientMessageId: payload.clientMessageId,
      messageId: result.messageId,
      status: result.status,
      createdAt: result.createdAt,
      duplicate: !result.newlyInserted,
    });
  }

  // ---------- REACTIONS ----------
  function onReactionSend(socket: Socket, payload: { kind?: string }) {
    const s = state.get(socket.id);
    if (!s) return;
    const r = s.rateLimiter.consume('reaction');
    if (!r.allowed) {
      metrics.wsRateLimitDropTotal.inc({ kind: 'reaction' });
      if (r.shouldKill) socket.disconnect(true);
      return;
    }
    if (typeof payload.kind !== 'string' || payload.kind.length === 0 || payload.kind.length > 64) {
      return;
    }
    reactionBatcher.enqueue(s.roomId, { identity: s.identity, kind: payload.kind });
  }

  // ---------- MODERATION ----------
  async function onMute(
    socket: Socket,
    payload: { targetIdentity?: string; reason?: string },
    ack?: (resp: unknown) => void,
  ) {
    const s = state.get(socket.id);
    if (!s) return;
    const r = s.rateLimiter.consume('moderation');
    if (!r.allowed) {
      metrics.wsRateLimitDropTotal.inc({ kind: 'moderation' });
      ack?.({ ok: false, error: { error: 'rate_limited' } });
      return;
    }
    if (!payload.targetIdentity) {
      ack?.({ ok: false, error: { error: 'missing_target' } });
      return;
    }
    try {
      await muteParticipant(moderationDeps, {
        roomId: s.roomId,
        targetIdentity: payload.targetIdentity,
        actorIdentity: s.identity,
        actorRole: s.role,
        reason: payload.reason,
        correlationId: `ws-${socket.id}`,
      });
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: serializeForwarded(err) });
    }
  }

  async function onHide(
    socket: Socket,
    payload: { messageId?: string; reason?: string },
    ack?: (resp: unknown) => void,
  ) {
    const s = state.get(socket.id);
    if (!s) return;
    if (!payload.messageId) {
      ack?.({ ok: false, error: { error: 'missing_message' } });
      return;
    }
    try {
      const hidden = await hideMessage(moderationDeps, {
        roomId: s.roomId,
        messageId: payload.messageId,
        actorIdentity: s.identity,
        actorRole: s.role,
        reason: payload.reason,
        correlationId: `ws-${socket.id}`,
      });
      ack?.({ ok: true, hidden });
    } catch (err) {
      ack?.({ ok: false, error: serializeForwarded(err) });
    }
  }

  async function onKick(
    socket: Socket,
    payload: { targetIdentity?: string; reason?: string },
    ack?: (resp: unknown) => void,
  ) {
    const s = state.get(socket.id);
    if (!s) return;
    if (!payload.targetIdentity) {
      ack?.({ ok: false, error: { error: 'missing_target' } });
      return;
    }
    try {
      const kicked = await kickParticipant(moderationDeps, {
        roomId: s.roomId,
        targetIdentity: payload.targetIdentity,
        actorIdentity: s.identity,
        actorRole: s.role,
        reason: payload.reason,
      });
      ack?.({ ok: true, kicked });
    } catch (err) {
      ack?.({ ok: false, error: serializeForwarded(err) });
    }
  }

  // ---------- DISCONNECT ----------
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

    const stopLeave = timeRedisOp('zrem');
    await presence
      .leave(s.roomId, socket.id)
      .catch((err: Error) => childLog.warn({ err }, 'presence_leave_failed'))
      .finally(stopLeave);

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

    metrics.wsDisconnectTotal.inc({ reason: wsReason });
    metrics.wsConnectionsActive.dec();
    metrics.roomParticipants.dec({ roomId: s.roomId });
    // Decrement the cross-process active counter; bump the rolling 60s
    // reconnect counter for "disconnected"-class drops (fluky network).
    void Promise.allSettled([
      opts.redis.decr('aurora:ws:active'),
      wsReason === 'disconnected'
        ? opts.redis
            .incr('aurora:ws:reconnects:60s')
            .then(() => opts.redis.expire('aurora:ws:reconnects:60s', 60))
        : Promise.resolve(),
    ]);

    socket.to(`room:${s.roomId}`).emit('participant:left', {
      identity: s.identity,
      reason: wsReason,
    });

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
          peakViewers: 0,
        },
      });
      await opts.eventStore.persist(endedEvent);
      await opts.eventBus.publish(endedEvent);
      childLog.info({ eventId: endedEvent.eventId }, 'live.ended');
      metrics.sessionEndedTotal.inc({ reason: 'last_viewer_left' });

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
      await reactionBatcher.flushAll();
      await io.close();
      subRedis.disconnect();
    },
  };
}

function mapDisconnectReason(reason: string): 'left' | 'disconnected' | 'kicked' {
  if (reason === 'client namespace disconnect' || reason === 'server namespace disconnect') {
    return 'left';
  }
  if (reason === 'server side disconnect') return 'kicked';
  return 'disconnected';
}

/** Forward an error to the client without leaking internals. */
function serializeForwarded(err: unknown): { error: string; message: string } {
  if (err instanceof AuroraError) return { error: err.code, message: err.message };
  return { error: 'internal_error', message: 'internal_error' };
}
