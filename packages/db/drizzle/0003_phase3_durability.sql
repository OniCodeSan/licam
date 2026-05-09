-- Aurora Realtime — Phase 3 durability migration.
-- Adds idempotency keys to recordings + the webhook_deliveries audit table.

-- ---------- core.recordings ----------
ALTER TABLE "core"."recordings"
  ADD COLUMN IF NOT EXISTS "client_egress_id" text,
  ADD COLUMN IF NOT EXISTS "failure_reason"    text,
  ADD COLUMN IF NOT EXISTS "metadata"          jsonb NOT NULL DEFAULT '{}'::jsonb;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "recordings_egress_id_idx"
  ON "core"."recordings" ("egress_id")
  WHERE "egress_id" IS NOT NULL;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "recordings_client_egress_id_idx"
  ON "core"."recordings" ("session_id", "client_egress_id")
  WHERE "client_egress_id" IS NOT NULL;
--> statement-breakpoint

-- ---------- core.webhook_deliveries ----------
CREATE TABLE IF NOT EXISTS "core"."webhook_deliveries" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "endpoint_id"     uuid NOT NULL,
  "event_id"        uuid NOT NULL,
  "event_type"      text NOT NULL,
  "attempts"        integer NOT NULL DEFAULT 0,
  "status"          text NOT NULL DEFAULT 'pending',
  "http_status"     integer,
  "response_body"   text,
  "error"           text,
  "next_attempt_at" timestamptz,
  "delivered_at"    timestamptz,
  "created_at"      timestamptz NOT NULL DEFAULT now(),
  "updated_at"      timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "webhook_deliveries_endpoint_event_idx"
  ON "core"."webhook_deliveries" ("endpoint_id", "event_id");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "webhook_deliveries_next_attempt_idx"
  ON "core"."webhook_deliveries" ("next_attempt_at")
  WHERE "status" = 'pending';
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "webhook_deliveries_status_idx"
  ON "core"."webhook_deliveries" ("status");
