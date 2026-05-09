-- Aurora Realtime — Phase 4 productization migration.
-- Adds plan / quota / usage / feature-flag / platform-config tables.
-- All tables use IF NOT EXISTS so re-applying the migration is safe.

-- ---------- core.plans ----------
-- Catalog of named plans. The plan FILE is the source of truth at runtime
-- (packages/shared/src/plan-catalog.ts); this table records the plan a
-- workspace is on for billing + quotas. Editing capabilities means editing
-- the file, not this table.
CREATE TABLE IF NOT EXISTS "core"."plans" (
  "key"          text PRIMARY KEY,
  "name"         text NOT NULL,
  "tier"         text NOT NULL DEFAULT 'free',         -- 'free' | 'starter' | 'growth' | 'enterprise'
  "is_public"    boolean NOT NULL DEFAULT true,
  "metadata"     jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at"   timestamptz NOT NULL DEFAULT now(),
  "updated_at"   timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint

-- ---------- core.workspace_plans ----------
-- Current plan + status per workspace. We keep history via append-only
-- usage_events; the row here is the latest authoritative plan.
CREATE TABLE IF NOT EXISTS "core"."workspace_plans" (
  "workspace_id"  uuid PRIMARY KEY REFERENCES "core"."workspaces"("id") ON DELETE CASCADE,
  "plan_key"      text NOT NULL REFERENCES "core"."plans"("key"),
  "status"        text NOT NULL DEFAULT 'active',      -- 'active' | 'past_due' | 'cancelled' | 'trialing'
  "started_at"    timestamptz NOT NULL DEFAULT now(),
  "ends_at"       timestamptz,
  "trial_ends_at" timestamptz,
  "metadata"      jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at"    timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "workspace_plans_status_idx"
  ON "core"."workspace_plans" ("status");
--> statement-breakpoint

-- ---------- core.feature_flags ----------
-- Workspace-scoped overrides on top of plan-derived defaults. NULL value
-- means "explicit unset" (use the plan default). The (workspace_id, key)
-- pair is unique so SDK reads collapse to a single row.
CREATE TABLE IF NOT EXISTS "core"."feature_flags" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" uuid NOT NULL REFERENCES "core"."workspaces"("id") ON DELETE CASCADE,
  "key"          text NOT NULL,
  "enabled"      boolean NOT NULL DEFAULT true,
  "value"        jsonb,
  "reason"       text,                                  -- audit trail; why was this flag set
  "created_at"   timestamptz NOT NULL DEFAULT now(),
  "updated_at"   timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "feature_flags_workspace_key_idx"
  ON "core"."feature_flags" ("workspace_id", "key");
--> statement-breakpoint

-- ---------- core.usage_events ----------
-- Append-only metered events. One row per metered occurrence (or per
-- aggregation bucket — see metric-specific docs). Aggregation queries are
-- always SUM/COUNT GROUP BY (workspace, metric, time-bucket).
--
-- Quantity is BIGINT to fit byte counts and concurrent-second-totals.
-- `event_id` lets emitters dedupe at the source (recording id, request id).
CREATE TABLE IF NOT EXISTS "core"."usage_events" (
  "id"            bigserial PRIMARY KEY,
  "workspace_id"  uuid NOT NULL REFERENCES "core"."workspaces"("id") ON DELETE CASCADE,
  "project_id"    uuid REFERENCES "core"."projects"("id") ON DELETE SET NULL,
  "metric"        text NOT NULL,                        -- 'api_request' | 'ws_concurrent_seconds' | 'recording_seconds' | 'webhook_delivery' | 'bandwidth_bytes'
  "quantity"      bigint NOT NULL DEFAULT 1,
  "event_id"      text,                                 -- caller-supplied dedup key (optional)
  "occurred_at"   timestamptz NOT NULL DEFAULT now(),
  "metadata"      jsonb NOT NULL DEFAULT '{}'::jsonb
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "usage_events_workspace_time_idx"
  ON "core"."usage_events" ("workspace_id", "metric", "occurred_at");
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "usage_events_dedup_idx"
  ON "core"."usage_events" ("workspace_id", "metric", "event_id")
  WHERE "event_id" IS NOT NULL;
--> statement-breakpoint

-- ---------- core.usage_aggregates ----------
-- Pre-computed daily rollups. The worker aggregator UPSERTs these from
-- usage_events. Quota checks read from here (cheap point-lookup) instead of
-- scanning the raw stream.
CREATE TABLE IF NOT EXISTS "core"."usage_aggregates" (
  "workspace_id"  uuid NOT NULL REFERENCES "core"."workspaces"("id") ON DELETE CASCADE,
  "metric"        text NOT NULL,
  "period"        text NOT NULL,                        -- 'day' | 'month'
  "bucket_start"  timestamptz NOT NULL,
  "quantity"      bigint NOT NULL DEFAULT 0,
  "updated_at"    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("workspace_id", "metric", "period", "bucket_start")
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "usage_aggregates_metric_bucket_idx"
  ON "core"."usage_aggregates" ("metric", "bucket_start");
--> statement-breakpoint

-- ---------- core.workspace_configs ----------
-- Workspace-scoped customer-facing platform configuration. One row per
-- workspace, lazily inserted on first read. All optional knobs live here so
-- the workspaces table stays narrow.
CREATE TABLE IF NOT EXISTS "core"."workspace_configs" (
  "workspace_id"        uuid PRIMARY KEY REFERENCES "core"."workspaces"("id") ON DELETE CASCADE,
  "branding"            jsonb NOT NULL DEFAULT '{}'::jsonb,   -- { logoUrl, primaryColor, accentColor, displayName }
  "embed"               jsonb NOT NULL DEFAULT '{}'::jsonb,   -- { theme, layout, customCss }
  "allowed_origins"     text[] NOT NULL DEFAULT ARRAY[]::text[],
  "embed_token_ttl_seconds"   integer NOT NULL DEFAULT 300,
  "session_token_ttl_seconds" integer NOT NULL DEFAULT 43200,
  "webhook_signing_version"   text    NOT NULL DEFAULT 'v1',
  "metadata"            jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at"          timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint

-- ---------- Seed default plan rows ----------
-- We seed `free` here so a fresh database can satisfy the FK from
-- workspace_plans. Other plans are populated by the catalog sync in
-- @aurora/shared (idempotent UPSERT).
INSERT INTO "core"."plans" ("key", "name", "tier", "is_public")
VALUES ('free', 'Free', 'free', true)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint

-- Seed workspace_plans for existing workspaces (idempotent).
INSERT INTO "core"."workspace_plans" ("workspace_id", "plan_key")
  SELECT id, COALESCE(plan, 'free') FROM "core"."workspaces"
ON CONFLICT ("workspace_id") DO NOTHING;
