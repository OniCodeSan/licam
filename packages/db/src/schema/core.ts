/**
 * Core OLTP schema.
 *
 * Phase 0 introduced auth + rooms.
 * Phase 0.5 adds the realtime/recording/webhook tables with future-proof
 * fields (metadata jsonb, connection_id, moderation flags). Domain logic
 * for those tables ships in Phases 2-4.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const core = pgSchema('core');

// ---------- Workspaces ----------
export const workspaces = core.table('workspaces', {
  id: uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  plan: text('plan').notNull().default('free'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

// ---------- Users ----------
export const users = core.table(
  'users',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    displayName: text('display_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    emailIdx: uniqueIndex('users_email_idx').on(sql`lower(${t.email})`),
  }),
);

// ---------- Workspace members ----------
export const workspaceMembers = core.table(
  'workspace_members',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'owner' | 'admin' | 'developer' | 'viewer'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.workspaceId, t.userId] }),
  }),
);

// ---------- Projects ----------
export const projects = core.table(
  'projects',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    env: text('env').notNull().default('live'), // 'test' | 'live'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    workspaceIdx: index('projects_workspace_idx').on(t.workspaceId),
  }),
);

// ---------- API keys ----------
export const apiKeys = core.table(
  'api_keys',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    prefix: text('prefix').notNull(),
    hash: text('hash').notNull(),
    scopes: text('scopes')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    activeIdx: index('api_keys_active_idx')
      .on(t.projectId)
      .where(sql`${t.revokedAt} IS NULL`),
    prefixIdx: index('api_keys_prefix_idx').on(t.prefix),
  }),
);

// ---------- Rooms ----------
export const rooms = core.table(
  'rooms',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    externalId: text('external_id'),
    visibility: text('visibility').notNull().default('public'),
    status: text('status').notNull().default('draft'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
    accessRules: jsonb('access_rules')
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    projectStatusIdx: index('rooms_project_status_idx').on(t.projectId, t.status),
    externalIdUnique: uniqueIndex('rooms_project_external_idx')
      .on(t.projectId, t.externalId)
      .where(sql`${t.externalId} IS NOT NULL`),
  }),
);

// ---------- Live sessions ----------
export const liveSessions = core.table(
  'live_sessions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    livekitRoom: text('livekit_room').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    peakViewers: integer('peak_viewers').notNull().default(0),
    totalViewers: integer('total_viewers').notNull().default(0),
  },
  (t) => ({
    roomTimeIdx: index('live_sessions_room_time_idx').on(t.roomId, t.startedAt),
  }),
);

// ---------- Live participants ----------
// `connection_id` lets multiple devices / reconnects coexist under one identity.
export const liveParticipants = core.table(
  'live_participants',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => liveSessions.id, { onDelete: 'cascade' }),
    identity: text('identity').notNull(),
    connectionId: text('connection_id').notNull(),
    role: text('role').notNull(), // 'host' | 'co_host' | 'viewer' | 'moderator'
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp('left_at', { withTimezone: true }),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => ({
    sessionIdx: index('live_participants_session_idx').on(t.sessionId),
    sessionConnUnique: uniqueIndex('live_participants_session_conn_idx').on(
      t.sessionId,
      t.connectionId,
    ),
    sessionIdentityIdx: index('live_participants_session_identity_idx').on(t.sessionId, t.identity),
  }),
);

// ---------- Chat messages ----------
// `metadata` is the future-proof container: replies, attachments, mentions,
// moderation flags, rich content. The `body` field stays plain text.
//
// `client_message_id` is the SDK-supplied dedup key. It's how we keep
// retries / reconnect-replays from creating duplicate rows: an INSERT with
// the same (room_id, client_message_id) hits the unique index and we return
// the existing row's id.
export const chatMessages = core.table(
  'chat_messages',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').references(() => liveSessions.id, { onDelete: 'set null' }),
    identity: text('identity').notNull(),
    clientMessageId: text('client_message_id'),
    body: text('body').notNull(),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text('status').notNull().default('visible'), // 'visible' | 'hidden' | 'deleted'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    roomTimeIdx: index('chat_messages_room_time_idx').on(t.roomId, t.createdAt),
    clientIdUnique: uniqueIndex('chat_messages_client_id_idx')
      .on(t.roomId, t.clientMessageId)
      .where(sql`${t.clientMessageId} IS NOT NULL`),
  }),
);

// ---------- Reactions ----------
export const reactions = core.table(
  'reactions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    identity: text('identity').notNull(),
    kind: text('kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    roomTimeIdx: index('reactions_room_time_idx').on(t.roomId, t.createdAt),
  }),
);

// ---------- Moderation events ----------
export const moderationEvents = core.table(
  'moderation_events',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    targetIdentity: text('target_identity').notNull(),
    actorIdentity: text('actor_identity').notNull(),
    action: text('action').notNull(), // 'mute' | 'kick' | 'ban' | 'hide_message' | ...
    reason: text('reason'),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    roomTimeIdx: index('moderation_events_room_time_idx').on(t.roomId, t.createdAt),
  }),
);

// ---------- Recordings ----------
// `client_egress_id` is the SDK-side dedup key (caller-supplied or generated).
// Two requests with the same value collapse to one row — important because
// LiveKit egress start is not free and double-starts cause duplicate files.
export const recordings = core.table(
  'recordings',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => liveSessions.id, { onDelete: 'cascade' }),
    clientEgressId: text('client_egress_id'),
    status: text('status').notNull().default('queued'), // 'queued' | 'processing' | 'ready' | 'failed'
    storageUrl: text('storage_url'),
    durationMs: bigint('duration_ms', { mode: 'number' }),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    egressId: text('egress_id'),
    failureReason: text('failure_reason'),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    readyAt: timestamp('ready_at', { withTimezone: true }),
  },
  (t) => ({
    sessionIdx: index('recordings_session_idx').on(t.sessionId),
    egressIdIdx: uniqueIndex('recordings_egress_id_idx')
      .on(t.egressId)
      .where(sql`${t.egressId} IS NOT NULL`),
    clientEgressIdIdx: uniqueIndex('recordings_client_egress_id_idx')
      .on(t.sessionId, t.clientEgressId)
      .where(sql`${t.clientEgressId} IS NOT NULL`),
  }),
);

// ---------- Webhook deliveries ----------
// One row per (endpoint, event). Updated as attempts accumulate. The unique
// constraint enforces "this endpoint sees this event at most once" semantics
// even when multiple workers race on the same fanout job.
export const webhookDeliveries = core.table(
  'webhook_deliveries',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    endpointId: uuid('endpoint_id').notNull(),
    eventId: uuid('event_id').notNull(),
    eventType: text('event_type').notNull(),
    attempts: integer('attempts').notNull().default(0),
    status: text('status').notNull().default('pending'), // 'pending' | 'success' | 'failed' | 'dlq'
    httpStatus: integer('http_status'),
    responseBody: text('response_body'),
    error: text('error'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    endpointEventUnique: uniqueIndex('webhook_deliveries_endpoint_event_idx').on(
      t.endpointId,
      t.eventId,
    ),
    nextAttemptIdx: index('webhook_deliveries_next_attempt_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'pending'`),
    statusIdx: index('webhook_deliveries_status_idx').on(t.status),
  }),
);

// ---------- Plans ----------
// The plan KEY references entries in the in-code catalog
// (packages/shared/src/plan-catalog.ts). The DB row exists so workspace_plans
// can FK to it and so admin tooling can list active plans.
export const plans = core.table('plans', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  tier: text('tier').notNull().default('free'),
  isPublic: boolean('is_public').notNull().default(true),
  metadata: jsonb('metadata')
    .notNull()
    .default(sql`'{}'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Workspace plans ----------
export const workspacePlans = core.table(
  'workspace_plans',
  {
    workspaceId: uuid('workspace_id')
      .primaryKey()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    planKey: text('plan_key')
      .notNull()
      .references(() => plans.key),
    status: text('status').notNull().default('active'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    statusIdx: index('workspace_plans_status_idx').on(t.status),
  }),
);

// ---------- Feature flags ----------
// Workspace-scoped overrides on top of plan-derived defaults.
export const featureFlags = core.table(
  'feature_flags',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    value: jsonb('value'),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    workspaceKeyUnique: uniqueIndex('feature_flags_workspace_key_idx').on(t.workspaceId, t.key),
  }),
);

// ---------- Usage events ----------
// Append-only metered events. One row per metered occurrence (or per
// aggregation bucket). `event_id` lets emitters dedupe at the source.
export const usageEvents = core.table(
  'usage_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    metric: text('metric').notNull(),
    quantity: bigint('quantity', { mode: 'number' }).notNull().default(1),
    eventId: text('event_id'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    metadata: jsonb('metadata')
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => ({
    workspaceTimeIdx: index('usage_events_workspace_time_idx').on(
      t.workspaceId,
      t.metric,
      t.occurredAt,
    ),
    dedupIdx: uniqueIndex('usage_events_dedup_idx')
      .on(t.workspaceId, t.metric, t.eventId)
      .where(sql`${t.eventId} IS NOT NULL`),
  }),
);

// ---------- Usage aggregates ----------
// Pre-computed rollups. Quota checks read from here (point-lookup).
export const usageAggregates = core.table(
  'usage_aggregates',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(),
    period: text('period').notNull(), // 'day' | 'month'
    bucketStart: timestamp('bucket_start', { withTimezone: true }).notNull(),
    quantity: bigint('quantity', { mode: 'number' }).notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.workspaceId, t.metric, t.period, t.bucketStart] }),
    metricBucketIdx: index('usage_aggregates_metric_bucket_idx').on(t.metric, t.bucketStart),
  }),
);

// ---------- Workspace configs ----------
export const workspaceConfigs = core.table('workspace_configs', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  branding: jsonb('branding')
    .notNull()
    .default(sql`'{}'::jsonb`),
  embed: jsonb('embed')
    .notNull()
    .default(sql`'{}'::jsonb`),
  allowedOrigins: text('allowed_origins')
    .array()
    .notNull()
    .default(sql`ARRAY[]::text[]`),
  embedTokenTtlSeconds: integer('embed_token_ttl_seconds').notNull().default(300),
  sessionTokenTtlSeconds: integer('session_token_ttl_seconds').notNull().default(43200),
  webhookSigningVersion: text('webhook_signing_version').notNull().default('v1'),
  metadata: jsonb('metadata')
    .notNull()
    .default(sql`'{}'::jsonb`),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Webhook endpoints ----------
export const webhookEndpoints = core.table(
  'webhook_endpoints',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    secret: text('secret').notNull(),
    events: text('events')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    projectActiveIdx: index('webhook_endpoints_project_active_idx')
      .on(t.projectId)
      .where(sql`${t.active} = true`),
  }),
);
