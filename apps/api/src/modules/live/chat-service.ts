/**
 * Chat write path.
 *
 * Idempotency contract:
 *   The SDK supplies `clientMessageId` (a UUID it generates). The unique
 *   partial index on `(room_id, client_message_id)` lets us:
 *     - INSERT … ON CONFLICT DO NOTHING RETURNING id
 *     - if no row returned, SELECT the existing one
 *   So the same SDK retry produces the same canonical messageId.
 *
 * Moderation hooks:
 *   Phase 2.5 ships a placeholder pre-filter (rejects empty/whitespace).
 *   Phase 3 plugs in the real automod chain (regex blocklist, AI hooks).
 */
import { schema, type DbClient } from '@aurora/db';
import { ValidationError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';

export interface ChatSendInput {
  roomId: string;
  sessionId: string;
  identity: string;
  body: string;
  metadata?: Record<string, unknown>;
  clientMessageId: string;
}

export interface ChatSendResult {
  messageId: string;
  identity: string;
  body: string;
  metadata: Record<string, unknown>;
  status: 'visible' | 'hidden' | 'deleted';
  createdAt: string;
  /** True when this call inserted the row; false on idempotent replay. */
  newlyInserted: boolean;
}

export async function persistChatMessage(
  db: DbClient,
  input: ChatSendInput,
): Promise<ChatSendResult> {
  const trimmed = input.body.trim();
  if (trimmed.length === 0) throw new ValidationError('chat_body_empty');
  if (trimmed.length > 2000) throw new ValidationError('chat_body_too_long');

  const metadata = input.metadata ?? {};

  // 1. Try INSERT — DO NOTHING on conflict so we can detect duplicates.
  const inserted = await db
    .insert(schema.chatMessages)
    .values({
      roomId: input.roomId,
      sessionId: input.sessionId,
      identity: input.identity,
      clientMessageId: input.clientMessageId,
      body: trimmed,
      metadata,
    })
    .onConflictDoNothing({
      target: [schema.chatMessages.roomId, schema.chatMessages.clientMessageId],
    })
    .returning({
      id: schema.chatMessages.id,
      body: schema.chatMessages.body,
      metadata: schema.chatMessages.metadata,
      status: schema.chatMessages.status,
      createdAt: schema.chatMessages.createdAt,
    });

  if (inserted.length > 0) {
    const row = inserted[0]!;
    return {
      messageId: row.id,
      identity: input.identity,
      body: row.body,
      metadata: row.metadata as Record<string, unknown>,
      status: row.status as 'visible' | 'hidden' | 'deleted',
      createdAt: row.createdAt.toISOString(),
      newlyInserted: true,
    };
  }

  // 2. Conflict — fetch the existing row.
  const [existing] = await db
    .select({
      id: schema.chatMessages.id,
      identity: schema.chatMessages.identity,
      body: schema.chatMessages.body,
      metadata: schema.chatMessages.metadata,
      status: schema.chatMessages.status,
      createdAt: schema.chatMessages.createdAt,
    })
    .from(schema.chatMessages)
    .where(
      and(
        eq(schema.chatMessages.roomId, input.roomId),
        eq(schema.chatMessages.clientMessageId, input.clientMessageId),
      ),
    )
    .limit(1);

  if (!existing) {
    // Race: another writer hit the conflict path AND deleted before our SELECT.
    // Treat as a transient error — the SDK retry path will re-attempt.
    throw new Error('chat_persist_race');
  }

  return {
    messageId: existing.id,
    identity: existing.identity,
    body: existing.body,
    metadata: existing.metadata as Record<string, unknown>,
    status: existing.status as 'visible' | 'hidden' | 'deleted',
    createdAt: existing.createdAt.toISOString(),
    newlyInserted: false,
  };
}

/** Fetch the most recent N messages in a room, oldest-first. */
export async function recentMessages(
  db: DbClient,
  roomId: string,
  limit: number,
): Promise<ChatSendResult[]> {
  const rows = await db
    .select({
      id: schema.chatMessages.id,
      identity: schema.chatMessages.identity,
      body: schema.chatMessages.body,
      metadata: schema.chatMessages.metadata,
      status: schema.chatMessages.status,
      createdAt: schema.chatMessages.createdAt,
    })
    .from(schema.chatMessages)
    .where(and(eq(schema.chatMessages.roomId, roomId), eq(schema.chatMessages.status, 'visible')))
    .orderBy(schema.chatMessages.createdAt)
    .limit(limit);
  return rows.map((row) => ({
    messageId: row.id,
    identity: row.identity,
    body: row.body,
    metadata: row.metadata as Record<string, unknown>,
    status: row.status as 'visible' | 'hidden' | 'deleted',
    createdAt: row.createdAt.toISOString(),
    newlyInserted: false,
  }));
}
