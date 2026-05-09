-- Aurora Realtime — initial Postgres setup.
-- Drizzle migrations (in packages/db) own all DDL. This file only handles
-- extensions and schemas that must exist before any migration runs.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS events;
