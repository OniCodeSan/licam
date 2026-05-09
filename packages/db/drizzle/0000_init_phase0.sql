-- Aurora Realtime — Phase 0 initial migration.
-- Schemas (`core`, `events`) and extensions are created by infrastructure/postgres/init.sql.

CREATE TABLE IF NOT EXISTS "core"."workspaces" (
  "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "slug"       text NOT NULL UNIQUE,
  "name"       text NOT NULL,
  "plan"       text NOT NULL DEFAULT 'free',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deleted_at" timestamptz
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "core"."users" (
  "id"            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "email"         text NOT NULL,
  "password_hash" text,
  "display_name"  text,
  "created_at"    timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_idx" ON "core"."users" (lower("email"));
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "core"."workspace_members" (
  "workspace_id" uuid NOT NULL REFERENCES "core"."workspaces"("id") ON DELETE CASCADE,
  "user_id"      uuid NOT NULL REFERENCES "core"."users"("id") ON DELETE CASCADE,
  "role"         text NOT NULL,
  "created_at"   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("workspace_id", "user_id")
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "core"."projects" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" uuid NOT NULL REFERENCES "core"."workspaces"("id") ON DELETE CASCADE,
  "name"         text NOT NULL,
  "env"          text NOT NULL DEFAULT 'live',
  "created_at"   timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "projects_workspace_idx" ON "core"."projects" ("workspace_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "core"."api_keys" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id"   uuid NOT NULL REFERENCES "core"."projects"("id") ON DELETE CASCADE,
  "prefix"       text NOT NULL,
  "hash"         text NOT NULL,
  "scopes"       text[] NOT NULL DEFAULT ARRAY[]::text[],
  "last_used_at" timestamptz,
  "revoked_at"   timestamptz,
  "created_at"   timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_keys_active_idx" ON "core"."api_keys" ("project_id") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_keys_prefix_idx" ON "core"."api_keys" ("prefix");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "core"."rooms" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id"   uuid NOT NULL REFERENCES "core"."projects"("id") ON DELETE CASCADE,
  "external_id"  text,
  "visibility"   text NOT NULL DEFAULT 'public',
  "status"       text NOT NULL DEFAULT 'draft',
  "scheduled_at" timestamptz,
  "metadata"     jsonb NOT NULL DEFAULT '{}'::jsonb,
  "access_rules" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at"   timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rooms_project_status_idx" ON "core"."rooms" ("project_id", "status");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rooms_project_external_idx" ON "core"."rooms" ("project_id", "external_id") WHERE "external_id" IS NOT NULL;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "events"."event_log" (
  "id"           bigserial PRIMARY KEY,
  "event_id"     uuid NOT NULL UNIQUE,
  "project_id"   uuid NOT NULL,
  "room_id"      uuid,
  "type"         text NOT NULL,
  "payload"      jsonb NOT NULL,
  "occurred_at"  timestamptz NOT NULL,
  "ingested_at"  timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_log_project_time_idx" ON "events"."event_log" ("project_id", "occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_log_room_time_idx" ON "events"."event_log" ("room_id", "occurred_at") WHERE "room_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_log_type_time_idx" ON "events"."event_log" ("type", "occurred_at");
