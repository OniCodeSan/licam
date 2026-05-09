/**
 * Internal domain event contracts.
 * These are the canonical types written to `events.event_log` and pushed onto
 * the Redis Streams event bus. Consumers (workers, projections, webhook
 * dispatchers) discriminate on `type`.
 *
 * NOTE: this is the contract surface — never break a field, only add new ones.
 *       Versioning is by `type` suffix when needed (e.g. `viewer.joined.v2`).
 */

export type EventType =
  | 'room.created'
  | 'room.updated'
  | 'live.started'
  | 'live.ended'
  | 'viewer.joined'
  | 'viewer.left'
  | 'message.sent'
  | 'message.hidden'
  | 'reaction.sent'
  | 'user.muted'
  | 'recording.started'
  | 'recording.completed'
  | 'recording.failed'
  | 'webhook.delivered'
  | 'webhook.failed';

export interface BaseEvent<T extends EventType, P> {
  /** Idempotency key — UUID v4. */
  eventId: string;
  /** Tenant scope. */
  projectId: string;
  /** Optional room scope. */
  roomId?: string;
  type: T;
  payload: P;
  /** When the event happened (publisher clock). */
  occurredAt: string; // ISO-8601
}

// ---------- Payloads ----------

export interface RoomCreatedPayload {
  visibility: 'public' | 'unlisted' | 'private' | 'premium';
  externalId?: string;
}

export interface LiveStartedPayload {
  sessionId: string;
  livekitRoom: string;
}

export interface LiveEndedPayload {
  sessionId: string;
  durationMs: number;
  peakViewers: number;
}

export interface ViewerJoinedPayload {
  sessionId: string;
  identity: string;
}

export interface ViewerLeftPayload {
  sessionId: string;
  identity: string;
  watchTimeMs: number;
}

export interface MessageSentPayload {
  messageId: string;
  identity: string;
  body: string;
}

export interface ReactionSentPayload {
  identity: string;
  kind: string;
}

export interface RecordingCompletedPayload {
  recordingId: string;
  storageUrl: string;
  durationMs: number;
  sizeBytes: number;
}

// ---------- Discriminated union ----------

export type DomainEvent =
  | BaseEvent<'room.created', RoomCreatedPayload>
  | BaseEvent<'room.updated', Partial<RoomCreatedPayload>>
  | BaseEvent<'live.started', LiveStartedPayload>
  | BaseEvent<'live.ended', LiveEndedPayload>
  | BaseEvent<'viewer.joined', ViewerJoinedPayload>
  | BaseEvent<'viewer.left', ViewerLeftPayload>
  | BaseEvent<'message.sent', MessageSentPayload>
  | BaseEvent<'message.hidden', { messageId: string; actor: string }>
  | BaseEvent<'reaction.sent', ReactionSentPayload>
  | BaseEvent<'user.muted', { identity: string; actor: string; reason?: string }>
  | BaseEvent<'recording.started', { sessionId: string; egressId: string }>
  | BaseEvent<'recording.completed', RecordingCompletedPayload>
  | BaseEvent<'recording.failed', { sessionId: string; egressId: string; error: string }>
  | BaseEvent<'webhook.delivered', { endpointId: string; eventId: string; statusCode: number }>
  | BaseEvent<'webhook.failed', { endpointId: string; eventId: string; error: string }>;
