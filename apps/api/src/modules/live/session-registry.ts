/**
 * Live-session registry.
 *
 * "Get-or-create the active live_session for a room" is called in two places:
 *   1. When a join-token is minted (we want the sessionId in the token).
 *   2. When a Socket.IO connection actually attaches.
 *
 * Both paths converge on a single row per room while a session is active.
 * Concurrency safety comes from a Postgres advisory lock keyed on the room
 * UUID — two concurrent join-token requests for the same room produce one
 * live_session, not two.
 */
import { schema, type DbClient } from '@aurora/db';
import { and, eq, isNull } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { liveKitRoomName } from './livekit.js';

export interface LiveSessionRecord {
  id: string;
  roomId: string;
  livekitRoom: string;
  startedAt: Date;
}

export async function ensureActiveSession(
  db: DbClient,
  roomId: string,
): Promise<{ session: LiveSessionRecord; created: boolean }> {
  // Stable advisory-lock key derived from the UUID.
  const lockKey = sql`('x'||substr(md5(${roomId}), 1, 16))::bit(64)::bigint`;

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${lockKey})`);

    const [existing] = await tx
      .select()
      .from(schema.liveSessions)
      .where(and(eq(schema.liveSessions.roomId, roomId), isNull(schema.liveSessions.endedAt)))
      .orderBy(schema.liveSessions.startedAt)
      .limit(1);

    if (existing) {
      return {
        session: {
          id: existing.id,
          roomId: existing.roomId,
          livekitRoom: existing.livekitRoom,
          startedAt: existing.startedAt,
        },
        created: false,
      };
    }

    const [created] = await tx
      .insert(schema.liveSessions)
      .values({ roomId, livekitRoom: liveKitRoomName(roomId) })
      .returning();
    return {
      session: {
        id: created!.id,
        roomId: created!.roomId,
        livekitRoom: created!.livekitRoom,
        startedAt: created!.startedAt,
      },
      created: true,
    };
  });
}

export async function endSessionIfEmpty(
  db: DbClient,
  sessionId: string,
): Promise<{ ended: boolean }> {
  return db.transaction(async (tx) => {
    const [{ activeCount } = { activeCount: 0 }] = await tx
      .select({ activeCount: sql<number>`count(*)::int` })
      .from(schema.liveParticipants)
      .where(
        and(
          eq(schema.liveParticipants.sessionId, sessionId),
          isNull(schema.liveParticipants.leftAt),
        ),
      );

    if (Number(activeCount) > 0) return { ended: false };

    const [updated] = await tx
      .update(schema.liveSessions)
      .set({ endedAt: new Date() })
      .where(and(eq(schema.liveSessions.id, sessionId), isNull(schema.liveSessions.endedAt)))
      .returning({ id: schema.liveSessions.id });
    return { ended: Boolean(updated) };
  });
}
