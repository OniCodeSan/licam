/**
 * Postgres-backed EventStore. Writes to `events.event_log` with
 * idempotent upsert on `event_id` (the unique constraint is the last-line
 * guarantee). Returns `true` if the row was newly inserted.
 */
import type { EventStore, TypedAuroraEvent } from '@aurora/shared';
import { eventLog } from './schema/events.js';
import type { DbClient } from './client.js';

export class PostgresEventStore implements EventStore {
  constructor(private readonly db: DbClient) {}

  async persist(event: TypedAuroraEvent): Promise<boolean> {
    const inserted = await this.db
      .insert(eventLog)
      .values({
        eventId: event.eventId,
        version: event.version,
        projectId: event.projectId,
        roomId: event.roomId,
        actorId: event.actorId,
        correlationId: event.correlationId,
        type: event.type,
        payload: event.payload,
        occurredAt: new Date(event.occurredAt),
      })
      .onConflictDoNothing({ target: eventLog.eventId })
      .returning({ id: eventLog.id });
    return inserted.length > 0;
  }
}
