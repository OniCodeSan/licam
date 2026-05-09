/**
 * Event store interface.
 *
 * The Postgres implementation lives in `@aurora/db` so consumers don't have
 * to depend on Drizzle. Tests use the in-memory variant below.
 */
import type { TypedAuroraEvent } from './events.js';

export interface EventStore {
  /**
   * Persist an event. Implementations MUST be idempotent on `eventId` —
   * a unique constraint or upsert is fine. Returns whether the event was
   * newly inserted (true) or already present (false).
   */
  persist(event: TypedAuroraEvent): Promise<boolean>;
}

export class InMemoryEventStore implements EventStore {
  private readonly seen = new Map<string, TypedAuroraEvent>();

  async persist(event: TypedAuroraEvent): Promise<boolean> {
    if (this.seen.has(event.eventId)) return false;
    this.seen.set(event.eventId, event);
    return true;
  }

  list(): TypedAuroraEvent[] {
    return [...this.seen.values()];
  }

  size(): number {
    return this.seen.size;
  }
}
