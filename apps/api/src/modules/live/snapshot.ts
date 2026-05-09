/**
 * Build the `room:snapshot` payload sent on connect AND on reconnect.
 *
 * The snapshot is the client's source-of-truth for late state — it lets a
 * brand-new connection populate participant lists, recent chat, etc.
 * without replaying the full event history.
 *
 * Snapshot scope (Phase 2.5):
 *   - participants: identities currently in the active live_session.
 *   - recentMessages: last N visible messages.
 *
 * What we DON'T include:
 *   - Reaction counts (Phase 6 analytics rollup will provide them).
 *   - Cursor / since-token for incremental sync (Phase 3+ when chat
 *     history grows enough to warrant pagination).
 */
import { schema, type DbClient } from '@aurora/db';
import { and, eq, isNull } from 'drizzle-orm';
import { recentMessages, type ChatSendResult } from './chat-service.js';

export interface RoomSnapshotPayload {
  /** Stable wire-format version. Bump when the shape changes. */
  v: 1;
  participants: Array<{ identity: string; role: string }>;
  recentMessages: ChatSendResult[];
}

export const RECENT_MESSAGES_LIMIT = 50;

export async function buildRoomSnapshot(
  db: DbClient,
  sessionId: string,
  roomId: string,
): Promise<RoomSnapshotPayload> {
  const participants = await db
    .selectDistinct({
      identity: schema.liveParticipants.identity,
      role: schema.liveParticipants.role,
    })
    .from(schema.liveParticipants)
    .where(
      and(eq(schema.liveParticipants.sessionId, sessionId), isNull(schema.liveParticipants.leftAt)),
    );

  const messages = await recentMessages(db, roomId, RECENT_MESSAGES_LIMIT);

  return {
    v: 1,
    participants,
    recentMessages: messages,
  };
}
