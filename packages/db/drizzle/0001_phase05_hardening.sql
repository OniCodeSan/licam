-- Aurora Realtime — Phase 0.5 hardening migration.
-- Adds versioning + correlation columns to events.event_log, and lays down
-- the realtime/recording/webhook tables with future-proof fields.

-- ---------- events.event_log ----------
ALTER TABLE "events"."event_log"
  ADD COLUMN IF NOT EXISTS "version"        integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "actor_id"       text,
  ADD COLUMN IF NOT EXISTS "correlation_id" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_log_correlation_idx"
  ON "events"."event_log" ("correlation_id")
  WHERE "correlation_id" IS NOT NULL;
--> statement-breakpoint

-- ---------- core.live_sessions ----------
CREATE TABLE IF NOT EXISTS "core"."live_sessions" (
  "id"            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "room_id"       uuid NOT NULL REFERENCES "core"."rooms"("id") ON DELETE CASCADE,
  "livekit_room"  text NOT NULL,
  "started_at"    timestamptz NOT NULL DEFAULT now(),
  "ended_at"      timestamptz,
  "peak_viewers"  integer NOT NULL DEFAULT 0,
  "total_viewers" integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_sessions_room_time_idx"
  ON "core"."live_sessions" ("room_id", "started_at");
--> statement-breakpoint

-- ---------- core.live_participants ----------
CREATE TABLE IF NOT EXISTS "core"."live_participants" (
  "id"            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "session_id"    uuid NOT NULL REFERENCES "core"."live_sessions"("id") ON DELETE CASCADE,
  "identity"      text NOT NULL,
  "connection_id" text NOT NULL,
  "role"          text NOT NULL,
  "joined_at"     timestamptz NOT NULL DEFAULT now(),
  "left_at"       timestamptz,
  "metadata"      jsonb NOT NULL DEFAULT '{}'::jsonb
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_participants_session_idx"
  ON "core"."live_participants" ("session_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "live_participants_session_conn_idx"
  ON "core"."live_participants" ("session_id", "connection_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_participants_session_identity_idx"
  ON "core"."live_participants" ("session_id", "identity");
--> statement-breakpoint

-- ---------- core.chat_messages ----------
CREATE TABLE IF NOT EXISTS "core"."chat_messages" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "room_id"     uuid NOT NULL REFERENCES "core"."rooms"("id") ON DELETE CASCADE,
  "session_id"  uuid REFERENCES "core"."live_sessions"("id") ON DELETE SET NULL,
  "identity"    text NOT NULL,
  "body"        text NOT NULL,
  "metadata"    jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status"      text NOT NULL DEFAULT 'visible',
  "created_at"  timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_messages_room_time_idx"
  ON "core"."chat_messages" ("room_id", "created_at");
--> statement-breakpoint

-- ---------- core.reactions ----------
CREATE TABLE IF NOT EXISTS "core"."reactions" (
  "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "room_id"    uuid NOT NULL REFERENCES "core"."rooms"("id") ON DELETE CASCADE,
  "identity"   text NOT NULL,
  "kind"       text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reactions_room_time_idx"
  ON "core"."reactions" ("room_id", "created_at");
--> statement-breakpoint

-- ---------- core.moderation_events ----------
CREATE TABLE IF NOT EXISTS "core"."moderation_events" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "room_id"         uuid NOT NULL REFERENCES "core"."rooms"("id") ON DELETE CASCADE,
  "target_identity" text NOT NULL,
  "actor_identity"  text NOT NULL,
  "action"          text NOT NULL,
  "reason"          text,
  "metadata"        jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at"      timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "moderation_events_room_time_idx"
  ON "core"."moderation_events" ("room_id", "created_at");
--> statement-breakpoint

-- ---------- core.recordings ----------
CREATE TABLE IF NOT EXISTS "core"."recordings" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "session_id"  uuid NOT NULL REFERENCES "core"."live_sessions"("id") ON DELETE CASCADE,
  "status"      text NOT NULL DEFAULT 'queued',
  "storage_url" text,
  "duration_ms" bigint,
  "size_bytes"  bigint,
  "egress_id"   text,
  "created_at"  timestamptz NOT NULL DEFAULT now(),
  "ready_at"    timestamptz
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recordings_session_idx"
  ON "core"."recordings" ("session_id");
--> statement-breakpoint

-- ---------- core.webhook_endpoints ----------
CREATE TABLE IF NOT EXISTS "core"."webhook_endpoints" (
  "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "core"."projects"("id") ON DELETE CASCADE,
  "url"        text NOT NULL,
  "secret"     text NOT NULL,
  "events"     text[] NOT NULL DEFAULT ARRAY[]::text[],
  "active"     boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "webhook_endpoints_project_active_idx"
  ON "core"."webhook_endpoints" ("project_id")
  WHERE "active" = true;
