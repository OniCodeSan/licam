/**
 * Moderation actions: mute, hide message, kick.
 *
 * Authorization: only `host`, `co_host`, `moderator` roles can perform
 * these actions. The role comes from the connection's verified embed
 * claims (the gateway's `state` map).
 *
 * Idempotency:
 *   - mute: append-only audit row; the application layer derives
 *     "currently muted?" from the most recent action per (room, target).
 *   - hide: UPDATE chat_messages SET status='hidden' WHERE … AND status='visible'.
 *     Returning zero rows means it was already hidden — we treat as no-op.
 *   - kick: best-effort socket disconnect via Socket.IO; the disconnect
 *     handler does the real cleanup (presence, viewer.left).
 */
import { schema, type DbClient } from '@aurora/db';
import {
  ForbiddenError,
  NotFoundError,
  buildEvent,
  type EventBus,
  type EventStore,
} from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { Namespace } from 'socket.io';

export type ModeratorRole = 'host' | 'co_host' | 'moderator';

const ALLOWED_ROLES: ModeratorRole[] = ['host', 'co_host', 'moderator'];

export function assertModeratorRole(role: string): asserts role is ModeratorRole {
  if (!ALLOWED_ROLES.includes(role as ModeratorRole)) {
    throw new ForbiddenError('moderator_role_required');
  }
}

export interface ModerationDeps {
  db: DbClient;
  ns: Namespace;
  eventBus: EventBus;
  eventStore: EventStore;
  resolveProjectId: (roomId: string) => string | undefined;
}

export interface MuteInput {
  roomId: string;
  targetIdentity: string;
  actorIdentity: string;
  actorRole: string;
  reason?: string;
  correlationId?: string;
}

export async function muteParticipant(deps: ModerationDeps, input: MuteInput): Promise<void> {
  assertModeratorRole(input.actorRole);
  const projectId = deps.resolveProjectId(input.roomId);
  if (!projectId) throw new NotFoundError('room_unknown_to_gateway');

  await deps.db.insert(schema.moderationEvents).values({
    roomId: input.roomId,
    actorIdentity: input.actorIdentity,
    targetIdentity: input.targetIdentity,
    action: 'mute',
    reason: input.reason,
  });

  const event = buildEvent({
    type: 'user.muted',
    version: 1,
    projectId,
    roomId: input.roomId,
    actorId: input.actorIdentity,
    correlationId: input.correlationId,
    payload: {
      identity: input.targetIdentity,
      actor: input.actorIdentity,
      reason: input.reason,
    },
  });
  await deps.eventStore.persist(event);
  await deps.eventBus.publish(event);

  deps.ns.to(`room:${input.roomId}`).emit('user:muted', {
    identity: input.targetIdentity,
    actor: input.actorIdentity,
    reason: input.reason,
  });
}

export interface HideMessageInput {
  roomId: string;
  messageId: string;
  actorIdentity: string;
  actorRole: string;
  reason?: string;
  correlationId?: string;
}

export async function hideMessage(deps: ModerationDeps, input: HideMessageInput): Promise<boolean> {
  assertModeratorRole(input.actorRole);
  const projectId = deps.resolveProjectId(input.roomId);
  if (!projectId) throw new NotFoundError('room_unknown_to_gateway');

  const updated = await deps.db
    .update(schema.chatMessages)
    .set({ status: 'hidden' })
    .where(
      and(
        eq(schema.chatMessages.id, input.messageId),
        eq(schema.chatMessages.roomId, input.roomId),
        eq(schema.chatMessages.status, 'visible'),
      ),
    )
    .returning({ id: schema.chatMessages.id });

  if (updated.length === 0) return false; // already hidden / not found — no-op

  await deps.db.insert(schema.moderationEvents).values({
    roomId: input.roomId,
    actorIdentity: input.actorIdentity,
    targetIdentity: 'message',
    action: 'hide_message',
    reason: input.reason,
    metadata: { messageId: input.messageId },
  });

  const event = buildEvent({
    type: 'message.hidden',
    version: 1,
    projectId,
    roomId: input.roomId,
    actorId: input.actorIdentity,
    correlationId: input.correlationId,
    payload: { messageId: input.messageId, actor: input.actorIdentity },
  });
  await deps.eventStore.persist(event);
  await deps.eventBus.publish(event);

  deps.ns.to(`room:${input.roomId}`).emit('chat:hidden', {
    messageId: input.messageId,
    actor: input.actorIdentity,
  });
  return true;
}

export interface KickInput {
  roomId: string;
  targetIdentity: string;
  actorIdentity: string;
  actorRole: string;
  reason?: string;
}

export async function kickParticipant(deps: ModerationDeps, input: KickInput): Promise<number> {
  assertModeratorRole(input.actorRole);
  const projectId = deps.resolveProjectId(input.roomId);
  if (!projectId) throw new NotFoundError('room_unknown_to_gateway');

  // Audit row.
  await deps.db.insert(schema.moderationEvents).values({
    roomId: input.roomId,
    actorIdentity: input.actorIdentity,
    targetIdentity: input.targetIdentity,
    action: 'kick',
    reason: input.reason,
  });

  // Find sockets in the room with the target identity and disconnect them.
  // The disconnect handler does the real participant + presence + event work.
  const sockets = await deps.ns.in(`room:${input.roomId}`).fetchSockets();
  let kicked = 0;
  for (const s of sockets) {
    const claims = (s.data as { claims?: { identity: string } }).claims;
    if (claims?.identity === input.targetIdentity) {
      s.disconnect(true);
      kicked += 1;
    }
  }

  // Audit-only event — actual viewer.left fires from the disconnect handler.
  // We don't emit a separate kick event here on the bus; the disconnect
  // emits viewer.left { reason: 'kicked' } automatically (mapDisconnectReason).
  return kicked;
}
