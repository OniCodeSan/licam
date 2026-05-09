/**
 * LiveKit webhook receiver.
 *
 * Wire path:
 *   POST /v1/livekit/webhook
 *   header: Authorization: <jwt signed by LiveKit with the shared secret>
 *
 * Idempotency:
 *   We dedupe by `event.id` (LiveKit's per-event UUID) using the shared
 *   IdempotencyStore (Redis). Out-of-order delivery is tolerated because
 *   each handler is idempotent on its target (status WHERE clauses, etc.).
 *
 * Phase 3 wires the egress lifecycle. Other LK event types (room_started,
 * participant_joined, …) duplicate state we already track via Aurora's own
 * gateway, so we ignore them for now (logged at debug).
 */
import type { IdempotencyStore } from '@aurora/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { WebhookReceiver, type WebhookEvent } from 'livekit-server-sdk';
import { z } from 'zod';
import type { RecordingService } from './service.js';

export interface LiveKitWebhookOptions {
  apiKey: string;
  apiSecret: string;
  recordings: RecordingService;
  idempotency: IdempotencyStore;
}

export function buildLivekitWebhookRoutes(opts: LiveKitWebhookOptions): FastifyPluginAsyncZod {
  const receiver = new WebhookReceiver(opts.apiKey, opts.apiSecret);

  return async (app) => {
    app.post(
      '/livekit/webhook',
      {
        // LiveKit POSTs `application/webhook+json` (effectively JSON).
        config: { rawBody: true },
        schema: {
          tags: ['webhooks'],
          summary: 'LiveKit egress + lifecycle webhook receiver.',
          response: {
            200: z.object({ ok: z.boolean() }),
            401: z.any(),
            500: z.any(),
          },
        },
      },
      async (req, reply) => {
        const auth = req.headers.authorization;
        if (typeof auth !== 'string' || auth.length === 0) {
          return reply.status(401).send({ error: 'missing_auth' });
        }
        const raw =
          typeof req.body === 'string'
            ? req.body
            : Buffer.isBuffer(req.body)
              ? req.body.toString('utf8')
              : JSON.stringify(req.body ?? {});

        let event: WebhookEvent;
        try {
          event = await receiver.receive(raw, auth, /* skipAuth */ false);
        } catch (err) {
          req.log.warn({ err }, 'livekit_webhook_invalid_signature');
          return reply.status(401).send({ error: 'invalid_signature' });
        }

        // Idempotency — LiveKit retries on non-2xx and the same event id arrives.
        const seen = await opts.idempotency.acquire(`lk:webhook:${event.id}`, 60 * 60 * 24);
        if (!seen) {
          req.log.debug({ eventId: event.id, type: event.event }, 'livekit_webhook_duplicate');
          return reply.send({ ok: true });
        }

        try {
          await dispatch(event, opts.recordings, req.log);
        } catch (err) {
          req.log.error(
            { err, eventId: event.id, type: event.event },
            'livekit_webhook_handler_failed',
          );
          // Throwing here would cause LiveKit to retry. We've already
          // reserved the idempotency slot; on a 5xx return, LK retries
          // and our dedup blocks the second pass. Better to surface 5xx
          // and let LK retry IF this was a transient DB blip, so don't
          // block dedup for transient failures.
          await safeRelease(opts.idempotency, `lk:webhook:${event.id}`);
          return reply.status(500).send({ error: 'handler_failed' });
        }

        return reply.send({ ok: true });
      },
    );
  };
}

async function dispatch(
  event: WebhookEvent,
  recordings: RecordingService,
  log: FastifyBaseLogger,
): Promise<void> {
  switch (event.event) {
    case 'egress_started': {
      if (!event.egressInfo?.egressId) return;
      log.info({ egressId: event.egressInfo.egressId }, 'lk.egress_started');
      await recordings.onEgressStarted({ egressId: event.egressInfo.egressId });
      return;
    }
    case 'egress_ended':
    case 'egress_updated': {
      if (!event.egressInfo?.egressId) return;
      // EGRESS_ENDING / EGRESS_COMPLETE / EGRESS_FAILED — LiveKit's status enum.
      const status = event.egressInfo.status;
      const finalStatuses = new Set([
        'EGRESS_COMPLETE',
        'EGRESS_FAILED',
        'EGRESS_ABORTED',
        'EGRESS_LIMIT_REACHED',
      ]);
      if (!finalStatuses.has(String(status))) {
        log.debug({ egressId: event.egressInfo.egressId, status }, 'lk.egress_progress');
        return;
      }
      const success = String(status) === 'EGRESS_COMPLETE';
      // LiveKit's protobuf-generated type uses `bigint` for sizes and exposes
      // a few legacy union-typed fields. We coerce through unknown to consume
      // only the parts we care about.
      interface LkFileResult {
        location?: string;
        filename?: string;
        size?: number | bigint;
      }
      const info = event.egressInfo as unknown as {
        fileResults?: LkFileResult[];
        file?: LkFileResult;
      };
      const file = info.fileResults?.[0] ?? info.file;
      const storageUrl: string | undefined = file?.location ?? file?.filename;
      const rawSize = file?.size;
      const sizeBytes =
        typeof rawSize === 'bigint'
          ? Number(rawSize)
          : typeof rawSize === 'number'
            ? rawSize
            : undefined;
      const startedAt = Number(event.egressInfo.startedAt ?? 0);
      const endedAt = Number(event.egressInfo.endedAt ?? 0);
      const durationMs =
        startedAt && endedAt ? Math.max(0, endedAt - startedAt) / 1_000_000 : undefined;
      log.info(
        { egressId: event.egressInfo.egressId, success, storageUrl, sizeBytes, durationMs },
        'lk.egress_ended',
      );
      await recordings.onEgressEnded({
        egressId: event.egressInfo.egressId,
        success,
        storageUrl,
        sizeBytes,
        durationMs,
        error: success ? undefined : `egress_${String(status).toLowerCase()}`,
      });
      return;
    }
    default:
      log.debug({ type: event.event }, 'lk.webhook_ignored');
  }
}

async function safeRelease(_store: IdempotencyStore, _key: string): Promise<void> {
  // The current IdempotencyStore interface doesn't expose a release primitive.
  // For now we accept the next retry will hit the dedup; the calling code
  // already returned a 500 so LK will retry, but our second pass will no-op.
  // (A future RedisIdempotencyStore.release(key) call goes here.)
  await Promise.resolve();
}
