-- Aurora Realtime — Phase 2.5 interactions migration.
-- Adds client_message_id to chat_messages for SDK-side idempotency.

ALTER TABLE "core"."chat_messages"
  ADD COLUMN IF NOT EXISTS "client_message_id" text;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "chat_messages_client_id_idx"
  ON "core"."chat_messages" ("room_id", "client_message_id")
  WHERE "client_message_id" IS NOT NULL;
