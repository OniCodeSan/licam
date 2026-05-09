/**
 * Postgres-backed EventStore. Writes to `events.event_log` with
 * idempotent upsert on `event_id` (the unique constraint is the last-line
 * guarantee). Returns `true` if the row was newly inserted.
 */
import { metrics, type EventStore, type TypedAuroraEvent } from '@aurora/shared';
import type { DbClient } from './client.js';
import { eventLog } from './schema/events.js';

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
    if (inserted.length > 0) {
      metrics.eventPersistedTotal.inc({ type: event.type });
      return true;
    }
    metrics.eventDuplicateDropTotal.inc({ type: event.type });
    return false;
  }
}
