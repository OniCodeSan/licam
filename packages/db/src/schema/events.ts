/**
 * Append-only event log. Single source of truth for analytics replay,
 * audit, and downstream projections. Partitioned by occurred_at month
 * (partition DDL is managed via raw SQL migration — Drizzle covers the
 * parent table only).
 *
 * `version` is the schema version of `payload` for the given `type`. Defaults
 * to 1; bumping unlocks payload-shape evolution while keeping replay safe.
 */
import { sql } from 'drizzle-orm';
import {
  bigserial,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const events = pgSchema('events');

export const eventLog = events.table(
  'event_log',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    eventId: uuid('event_id').notNull().unique(),
    version: integer('version').notNull().default(1),
    projectId: uuid('project_id').notNull(),
    roomId: uuid('room_id'),
    actorId: text('actor_id'),
    correlationId: text('correlation_id'),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    ingestedAt: timestamp('ingested_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    projectTimeIdx: index('event_log_project_time_idx').on(t.projectId, t.occurredAt),
    roomTimeIdx: index('event_log_room_time_idx')
      .on(t.roomId, t.occurredAt)
      .where(sql`${t.roomId} IS NOT NULL`),
    typeTimeIdx: index('event_log_type_time_idx').on(t.type, t.occurredAt),
    correlationIdx: index('event_log_correlation_idx')
      .on(t.correlationId)
      .where(sql`${t.correlationId} IS NOT NULL`),
  }),
);
