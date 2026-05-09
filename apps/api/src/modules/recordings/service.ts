/**
 * Recording orchestration.
 *
 * State machine:
 *   queued        → start requested but LiveKit hasn't ack'd yet
 *   processing    → LiveKit egress is running (egress_started webhook)
 *   ready         → egress finished + storage URL persisted (egress_ended ok)
 *   failed        → terminal failure (LK error / orphan timeout)
 *
 * Idempotency:
 *   - `clientEgressId` (caller-supplied) deduplicates `start()` retries.
 *   - LiveKit's `egress_id` deduplicates inbound webhooks.
 *   - `recording.persist()` for emitted events deduplicates on the bus.
 *
 * Reaper hooks:
 *   - rows in `queued` or `processing` for >2 h are reclaimed via the
 *     reaper's recording-orphan path (Phase 1.5 reaper extends below).
 */
import { type EgressClient, EncodedFileType, type EncodedFileOutput } from 'livekit-server-sdk';
import { schema, type DbClient } from '@aurora/db';
import {
  ConflictError,
  NotFoundError,
  buildEvent,
  type EventBus,
  type EventStore,
} from '@aurora/shared';
import { and, eq, isNull } from 'drizzle-orm';

export type RecordingStatus = 'queued' | 'processing' | 'ready' | 'failed';

export interface RecordingRecord {
  id: string;
  sessionId: string;
  status: RecordingStatus;
  storageUrl: string | null;
  durationMs: number | null;
  sizeBytes: number | null;
  egressId: string | null;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  readyAt: string | null;
}

export interface RecordingServiceDeps {
  db: DbClient;
  eventBus: EventBus;
  eventStore: EventStore;
  egress: EgressClient;
  livekitRoomFor: (sessionId: string) => Promise<{
    livekitRoom: string;
    roomId: string;
    projectId: string;
  } | null>;
  /** Storage layout: where recordings should be uploaded by LiveKit. */
  bucket: string;
  bucketRegion: string;
  bucketEndpoint: string;
  bucketAccessKey: string;
  bucketSecret: string;
}

export interface StartRecordingInput {
  sessionId: string;
  /** Caller-supplied dedup key. Generate one per logical start. */
  clientEgressId: string;
  metadata?: Record<string, unknown>;
}

export class RecordingService {
  constructor(private readonly deps: RecordingServiceDeps) {}

  /** Start a room-composite egress and return the queued recording row. */
  async start(input: StartRecordingInput): Promise<RecordingRecord> {
    const ctx = await this.deps.livekitRoomFor(input.sessionId);
    if (!ctx) throw new NotFoundError('session_not_found');

    // 1. Reserve a row idempotently.
    const inserted = await this.deps.db
      .insert(schema.recordings)
      .values({
        sessionId: input.sessionId,
        clientEgressId: input.clientEgressId,
        status: 'queued',
        metadata: input.metadata ?? {},
      })
      .onConflictDoNothing({
        target: [schema.recordings.sessionId, schema.recordings.clientEgressId],
      })
      .returning();

    let recording: typeof schema.recordings.$inferSelect;
    if (inserted.length > 0) {
      recording = inserted[0]!;
    } else {
      // Idempotent replay — return the existing row. Don't re-call LiveKit.
      const [existing] = await this.deps.db
        .select()
        .from(schema.recordings)
        .where(
          and(
            eq(schema.recordings.sessionId, input.sessionId),
            eq(schema.recordings.clientEgressId, input.clientEgressId),
          ),
        )
        .limit(1);
      if (!existing) throw new ConflictError('recording_race');
      return toRecord(existing);
    }

    // 2. Ask LiveKit to start the egress.
    // The S3 sink shape on EncodedFileOutput differs across LK SDK minors
    // (`s3` vs `output: { s3 }`). We cast to keep this code source-compatible.
    const objectKey = `recordings/${ctx.roomId}/${recording.id}.mp4`;
    const fileOutput = {
      filepath: objectKey,
      fileType: EncodedFileType.MP4,
      s3: {
        accessKey: this.deps.bucketAccessKey,
        secret: this.deps.bucketSecret,
        bucket: this.deps.bucket,
        endpoint: this.deps.bucketEndpoint,
        region: this.deps.bucketRegion,
        forcePathStyle: true,
      },
    } as unknown as EncodedFileOutput;

    let egressId: string | undefined;
    try {
      const info = await this.deps.egress.startRoomCompositeEgress(
        ctx.livekitRoom,
        { file: fileOutput },
        {},
      );
      egressId = info.egressId;
    } catch (err) {
      // Roll the row to failed so it doesn't sit forever — the reaper would
      // otherwise eventually reclaim it but failing fast is better DX.
      await this.markFailed(recording.id, `livekit_start_failed: ${describe(err)}`);
      throw err;
    }

    if (!egressId) {
      await this.markFailed(recording.id, 'livekit_no_egress_id');
      throw new Error('livekit_no_egress_id');
    }

    // 3. Persist egressId. We don't await an event yet — egress_started
    // webhook fires shortly after and emits recording.started.
    await this.deps.db
      .update(schema.recordings)
      .set({ egressId, metadata: { ...(recording.metadata as object), objectKey } })
      .where(eq(schema.recordings.id, recording.id));

    return toRecord({
      ...recording,
      egressId,
      metadata: { ...(recording.metadata as object), objectKey },
    });
  }

  /** Stop a running egress. The LiveKit `egress_ended` webhook does the rest. */
  async stop(recordingId: string): Promise<void> {
    const [row] = await this.deps.db
      .select()
      .from(schema.recordings)
      .where(eq(schema.recordings.id, recordingId))
      .limit(1);
    if (!row) throw new NotFoundError('recording_not_found');
    if (!row.egressId) throw new ConflictError('recording_has_no_egress');
    if (row.status === 'ready' || row.status === 'failed') return; // already terminal

    await this.deps.egress.stopEgress(row.egressId);
  }

  /** Apply a LiveKit `egress_started` webhook. */
  async onEgressStarted(input: { egressId: string }): Promise<void> {
    const [row] = await this.deps.db
      .update(schema.recordings)
      .set({ status: 'processing' })
      .where(
        and(eq(schema.recordings.egressId, input.egressId), eq(schema.recordings.status, 'queued')),
      )
      .returning();
    if (!row) return; // already processing or unknown egress; idempotent no-op

    const ctx = await this.deps.livekitRoomFor(row.sessionId);
    if (!ctx) return;

    const event = buildEvent({
      type: 'recording.started',
      version: 1,
      projectId: ctx.projectId,
      roomId: ctx.roomId,
      actorId: 'system',
      payload: { sessionId: row.sessionId, egressId: input.egressId },
    });
    await this.deps.eventStore.persist(event);
    await this.deps.eventBus.publish(event);
  }

  /** Apply a LiveKit `egress_ended` webhook. Storage URL = the file location. */
  async onEgressEnded(input: {
    egressId: string;
    success: boolean;
    storageUrl?: string;
    durationMs?: number;
    sizeBytes?: number;
    error?: string;
  }): Promise<void> {
    const [row] = await this.deps.db
      .select()
      .from(schema.recordings)
      .where(eq(schema.recordings.egressId, input.egressId))
      .limit(1);
    if (!row) return;
    if (row.status === 'ready' || row.status === 'failed') return; // idempotent

    if (!input.success) {
      await this.markFailed(row.id, input.error ?? 'egress_failed');
      const ctx = await this.deps.livekitRoomFor(row.sessionId);
      if (!ctx) return;
      const event = buildEvent({
        type: 'recording.failed',
        version: 1,
        projectId: ctx.projectId,
        roomId: ctx.roomId,
        actorId: 'system',
        payload: {
          sessionId: row.sessionId,
          egressId: input.egressId,
          error: input.error ?? 'egress_failed',
        },
      });
      await this.deps.eventStore.persist(event);
      await this.deps.eventBus.publish(event);
      return;
    }

    const updated = await this.deps.db
      .update(schema.recordings)
      .set({
        status: 'ready',
        storageUrl: input.storageUrl ?? row.storageUrl,
        durationMs: input.durationMs ?? row.durationMs,
        sizeBytes: input.sizeBytes ?? row.sizeBytes,
        readyAt: new Date(),
      })
      .where(and(eq(schema.recordings.id, row.id), isNull(schema.recordings.readyAt)))
      .returning();
    if (updated.length === 0) return;

    const ctx = await this.deps.livekitRoomFor(row.sessionId);
    if (!ctx) return;

    const event = buildEvent({
      type: 'recording.completed',
      version: 1,
      projectId: ctx.projectId,
      roomId: ctx.roomId,
      actorId: 'system',
      payload: {
        recordingId: row.id,
        storageUrl: input.storageUrl ?? '',
        durationMs: input.durationMs ?? 0,
        sizeBytes: input.sizeBytes ?? 0,
      },
    });
    await this.deps.eventStore.persist(event);
    await this.deps.eventBus.publish(event);
  }

  private async markFailed(recordingId: string, reason: string): Promise<void> {
    await this.deps.db
      .update(schema.recordings)
      .set({ status: 'failed', failureReason: reason, readyAt: new Date() })
      .where(eq(schema.recordings.id, recordingId));
  }
}

function toRecord(row: typeof schema.recordings.$inferSelect): RecordingRecord {
  return {
    id: row.id,
    sessionId: row.sessionId,
    status: row.status as RecordingStatus,
    storageUrl: row.storageUrl,
    durationMs: row.durationMs,
    sizeBytes: row.sizeBytes,
    egressId: row.egressId,
    failureReason: row.failureReason,
    metadata: row.metadata as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
    readyAt: row.readyAt ? row.readyAt.toISOString() : null,
  };
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  return JSON.stringify(err).slice(0, 200);
}
