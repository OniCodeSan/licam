/**
 * Per-room reaction batcher.
 *
 * Reactions are HIGH frequency, LOW value individually. Server-side we:
 *   1. Coalesce inbound `reaction:send` events per room into a Batcher
 *      (max 200 items / max 250 ms — tunable).
 *   2. On flush, compute counts per `kind`, broadcast a single
 *      `reaction:burst { counts }` to the room namespace, persist the
 *      batched rows in one INSERT.
 *
 * Throttling on the SOURCE side is the per-connection ConnectionRateLimiter;
 * this batcher is the BROADCAST throttle that protects every other client.
 */
import { Batcher } from '@aurora/realtime-core';
import { schema, type DbClient } from '@aurora/db';
import { buildEvent, type EventBus, type EventStore, type Logger } from '@aurora/shared';
import type { Namespace } from 'socket.io';

export interface ReactionEntry {
  identity: string;
  kind: string;
}

export interface ReactionBatcherDeps {
  db: DbClient;
  ns: Namespace;
  eventBus: EventBus;
  eventStore: EventStore;
  logger: Logger;
  /** Resolves a roomId → projectId so events carry tenant scope. */
  resolveProjectId: (roomId: string) => string | undefined;
}

export interface ReactionBatcherOptions {
  maxItems?: number;
  maxIntervalMs?: number;
  /** Hard ceiling per room before we start dropping. */
  maxQueueSize?: number;
}

export class RoomReactionBatcher {
  private readonly batcher: Batcher<ReactionEntry>;

  constructor(
    private readonly deps: ReactionBatcherDeps,
    opts: ReactionBatcherOptions = {},
  ) {
    this.batcher = new Batcher<ReactionEntry>({
      maxItems: opts.maxItems ?? 200,
      maxIntervalMs: opts.maxIntervalMs ?? 250,
      maxQueueSize: opts.maxQueueSize ?? 1000,
      flush: (roomId, items) => this.flush(roomId, items),
      onDrop: (roomId, dropped) => {
        this.deps.logger.warn({ roomId, dropped }, 'reaction.batcher.drop');
      },
    });
  }

  enqueue(roomId: string, entry: ReactionEntry): void {
    this.batcher.add(roomId, entry);
  }

  /** Drain on shutdown to avoid losing in-flight bursts. */
  async flushAll(): Promise<void> {
    await this.batcher.flushAll();
  }

  private async flush(roomId: string, items: ReactionEntry[]): Promise<void> {
    if (items.length === 0) return;
    const projectId = this.deps.resolveProjectId(roomId);
    if (!projectId) {
      this.deps.logger.warn({ roomId, items: items.length }, 'reaction.batcher.no_project');
      return;
    }

    const counts: Record<string, number> = {};
    for (const r of items) counts[r.kind] = (counts[r.kind] ?? 0) + 1;

    // Persist (best-effort batch insert). DB write failure must NOT prevent
    // the broadcast — the user already saw their reaction "land".
    try {
      await this.deps.db.insert(schema.reactions).values(
        items.map((r) => ({
          roomId,
          identity: r.identity,
          kind: r.kind,
        })),
      );
    } catch (err) {
      this.deps.logger.warn({ err, roomId, items: items.length }, 'reaction.persist_failed');
    }

    // Broadcast the coalesced burst.
    this.deps.ns.to(`room:${roomId}`).emit('reaction:burst', { counts });

    // One bus event per kind in the batch (not per reaction). Analytics
    // can derive totals from the room+time window. This keeps the event
    // log bounded under reaction storms.
    for (const [kind] of Object.entries(counts)) {
      const rep = items.find((r) => r.kind === kind)!.identity;
      const event = buildEvent({
        type: 'reaction.sent',
        version: 1,
        projectId,
        roomId,
        actorId: rep,
        payload: { identity: rep, kind },
      });
      void this.deps.eventStore.persist(event).catch(() => undefined);
      void this.deps.eventBus.publish(event).catch(() => undefined);
    }
  }
}
