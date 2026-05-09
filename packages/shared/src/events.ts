/**
 * Aurora Realtime — canonical event envelope.
 *
 * Every internal event (Redis Streams + events.event_log + webhook fanout)
 * uses this exact shape. The envelope is generic over `payload`; payload
 * shape is defined per `type` in the registry below.
 *
 * Versioning rule:
 *   - bump `version` whenever an existing payload's shape changes in a
 *     non-additive way. Consumers must handle every version they're declared
 *     to support.
 *
 * Idempotency:
 *   - `eventId` is the dedup key (UUID v4). Producers should reuse the same
 *     eventId on retry; consumers MUST treat duplicates as a no-op.
 *
 * Correlation:
 *   - `correlationId` ties together events that belong to one user-visible
 *     action (e.g. one HTTP request fanning out into 5 events).
 */
import { z } from 'zod';

// ----------------------------------------------------------------------------
// Envelope
// ----------------------------------------------------------------------------

export const auroraEventEnvelope = z.object({
  eventId: z.string().uuid(),
  version: z.number().int().min(1),
  type: z.string().min(1),
  occurredAt: z.string().datetime({ offset: true }),
  projectId: z.string().uuid(),
  roomId: z.string().uuid().optional(),
  actorId: z.string().optional(),
  correlationId: z.string().optional(),
  payload: z.unknown(),
});

export interface AuroraEvent<TPayload = unknown> {
  eventId: string;
  version: number;
  type: string;
  occurredAt: string;
  projectId: string;
  roomId?: string;
  actorId?: string;
  correlationId?: string;
  payload: TPayload;
}

// ----------------------------------------------------------------------------
// Per-type payload schemas
// ----------------------------------------------------------------------------

export const roomCreatedV1 = z.object({
  visibility: z.enum(['public', 'unlisted', 'private', 'premium']),
  externalId: z.string().optional(),
});
export type RoomCreatedV1 = z.infer<typeof roomCreatedV1>;

export const roomUpdatedV1 = roomCreatedV1.partial();
export type RoomUpdatedV1 = z.infer<typeof roomUpdatedV1>;

export const liveStartedV1 = z.object({
  sessionId: z.string().uuid(),
  livekitRoom: z.string().min(1),
});
export type LiveStartedV1 = z.infer<typeof liveStartedV1>;

export const liveEndedV1 = z.object({
  sessionId: z.string().uuid(),
  durationMs: z.number().int().nonnegative(),
  peakViewers: z.number().int().nonnegative(),
});
export type LiveEndedV1 = z.infer<typeof liveEndedV1>;

export const viewerJoinedV1 = z.object({
  sessionId: z.string().uuid(),
  identity: z.string().min(1),
  connectionId: z.string().min(1),
});
export type ViewerJoinedV1 = z.infer<typeof viewerJoinedV1>;

export const viewerLeftV1 = z.object({
  sessionId: z.string().uuid(),
  identity: z.string().min(1),
  connectionId: z.string().min(1),
  watchTimeMs: z.number().int().nonnegative(),
  reason: z.enum(['disconnected', 'left', 'kicked']).default('left'),
});
export type ViewerLeftV1 = z.infer<typeof viewerLeftV1>;

export const messageSentV1 = z.object({
  messageId: z.string().uuid(),
  identity: z.string().min(1),
  body: z.string().min(1).max(2000),
  metadata: z.record(z.unknown()).default({}),
});
export type MessageSentV1 = z.infer<typeof messageSentV1>;

export const messageHiddenV1 = z.object({
  messageId: z.string().uuid(),
  actor: z.string().min(1),
});
export type MessageHiddenV1 = z.infer<typeof messageHiddenV1>;

export const reactionSentV1 = z.object({
  identity: z.string().min(1),
  kind: z.string().min(1).max(64),
});
export type ReactionSentV1 = z.infer<typeof reactionSentV1>;

export const userMutedV1 = z.object({
  identity: z.string().min(1),
  actor: z.string().min(1),
  reason: z.string().optional(),
});
export type UserMutedV1 = z.infer<typeof userMutedV1>;

export const recordingStartedV1 = z.object({
  sessionId: z.string().uuid(),
  egressId: z.string().min(1),
});
export type RecordingStartedV1 = z.infer<typeof recordingStartedV1>;

export const recordingCompletedV1 = z.object({
  recordingId: z.string().uuid(),
  storageUrl: z.string().url(),
  durationMs: z.number().int().nonnegative(),
  sizeBytes: z.number().int().nonnegative(),
});
export type RecordingCompletedV1 = z.infer<typeof recordingCompletedV1>;

export const recordingFailedV1 = z.object({
  sessionId: z.string().uuid(),
  egressId: z.string().min(1),
  error: z.string(),
});
export type RecordingFailedV1 = z.infer<typeof recordingFailedV1>;

export const webhookDeliveredV1 = z.object({
  endpointId: z.string().uuid(),
  eventId: z.string().uuid(),
  statusCode: z.number().int(),
});
export type WebhookDeliveredV1 = z.infer<typeof webhookDeliveredV1>;

export const webhookFailedV1 = z.object({
  endpointId: z.string().uuid(),
  eventId: z.string().uuid(),
  error: z.string(),
  attempt: z.number().int().min(1),
});
export type WebhookFailedV1 = z.infer<typeof webhookFailedV1>;

// ----------------------------------------------------------------------------
// Registry — maps (type, version) → payload schema.
// Keep this exhaustive; the builder + validator both read from it.
// ----------------------------------------------------------------------------

export const eventRegistry = {
  'room.created': { 1: roomCreatedV1 },
  'room.updated': { 1: roomUpdatedV1 },
  'live.started': { 1: liveStartedV1 },
  'live.ended': { 1: liveEndedV1 },
  'viewer.joined': { 1: viewerJoinedV1 },
  'viewer.left': { 1: viewerLeftV1 },
  'message.sent': { 1: messageSentV1 },
  'message.hidden': { 1: messageHiddenV1 },
  'reaction.sent': { 1: reactionSentV1 },
  'user.muted': { 1: userMutedV1 },
  'recording.started': { 1: recordingStartedV1 },
  'recording.completed': { 1: recordingCompletedV1 },
  'recording.failed': { 1: recordingFailedV1 },
  'webhook.delivered': { 1: webhookDeliveredV1 },
  'webhook.failed': { 1: webhookFailedV1 },
} as const;

export type EventRegistry = typeof eventRegistry;
export type EventTypeName = keyof EventRegistry;

type RegistryFor<T extends EventTypeName> = EventRegistry[T];
type VersionsFor<T extends EventTypeName> = keyof RegistryFor<T>;
type PayloadFor<T extends EventTypeName, V extends VersionsFor<T>> = z.infer<
  RegistryFor<T>[V] extends z.ZodTypeAny ? RegistryFor<T>[V] : never
>;

/** Strongly-typed envelope for a registered (type, version) pair. */
export type TypedAuroraEvent<
  T extends EventTypeName = EventTypeName,
  V extends VersionsFor<T> = VersionsFor<T>,
> = AuroraEvent<PayloadFor<T, V>> & { type: T; version: V & number };

// ----------------------------------------------------------------------------
// Builders + validators
// ----------------------------------------------------------------------------

export interface BuildEventInput<T extends EventTypeName, V extends VersionsFor<T>> {
  type: T;
  version: V;
  projectId: string;
  payload: PayloadFor<T, V>;
  roomId?: string;
  actorId?: string;
  correlationId?: string;
  /** Override for tests / replay. Defaults to crypto.randomUUID(). */
  eventId?: string;
  /** Override for tests / replay. Defaults to new Date().toISOString(). */
  occurredAt?: string;
}

export function buildEvent<T extends EventTypeName, V extends VersionsFor<T>>(
  input: BuildEventInput<T, V>,
): TypedAuroraEvent<T, V> {
  const schema = (eventRegistry[input.type] as Record<number, z.ZodTypeAny>)[
    input.version as number
  ];
  if (!schema) {
    throw new Error(`Unknown event type/version: ${input.type}@${String(input.version)}`);
  }
  const parsed = schema.parse(input.payload) as PayloadFor<T, V>;
  return {
    eventId: input.eventId ?? crypto.randomUUID(),
    version: input.version as V & number,
    type: input.type,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    projectId: input.projectId,
    roomId: input.roomId,
    actorId: input.actorId,
    correlationId: input.correlationId,
    payload: parsed,
  };
}

/** Validate an unknown wire-shape event against the registry. Throws on mismatch. */
export function parseEvent(input: unknown): TypedAuroraEvent {
  const env = auroraEventEnvelope.parse(input);
  const versions = eventRegistry[env.type as EventTypeName];
  if (!versions) {
    throw new Error(`Unknown event type: ${env.type}`);
  }
  const schema = (versions as Record<number, z.ZodTypeAny>)[env.version];
  if (!schema) {
    throw new Error(`Unsupported version for ${env.type}: v${env.version}`);
  }
  const payload: unknown = schema.parse(env.payload);
  return { ...env, payload } as TypedAuroraEvent;
}

/** Non-throwing variant for use on hot paths (consumers can choose to drop). */
export function safeParseEvent(
  input: unknown,
): { ok: true; event: TypedAuroraEvent } | { ok: false; error: string } {
  try {
    return { ok: true, event: parseEvent(input) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
