/**
 * First-run handoff endpoints.
 *
 * The bootstrap container drops `.demo.json` into a shared volume containing
 * a freshly-minted session JWT for the demo workspace's owner. The dashboard
 * calls `GET /v1/first-run` on every cold load to:
 *
 *   - check whether a demo workspace exists ("is this a first boot?")
 *   - get the auto-login session token
 *   - get the api key + room id to pre-fill the snippet
 *
 * Once the operator has acknowledged the wizard ("dismissFirstRun"), we
 * delete the .demo.json so subsequent boots don't reissue tokens.
 *
 * No auth: this endpoint exposes a token that already exists in a shared
 * volume on the host. Treat it as part of the install handoff, not a
 * production surface. In production we DON'T mount the shared volume, so
 * the file simply isn't there and the endpoint returns 404.
 */
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

interface DemoState {
  workspaceId: string;
  workspaceSlug: string;
  ownerEmail: string;
  ownerUserId: string;
  sessionToken: string;
  sessionExpiresAt: string;
  projectId: string;
  apiKeyId: string;
  apiKeyPrefix: string;
  apiKeyRaw: string;
  roomId: string;
  webhookEndpointId: string;
  createdAt: string;
}

function readDemoState(path: string): DemoState | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as DemoState;
  } catch {
    return null;
  }
}

export const firstRunRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/v1/first-run',
    {
      schema: {
        tags: ['system'],
        summary: 'First-boot handoff: demo session token + api key for the dashboard wizard.',
        response: { 200: z.any(), 404: z.any() },
      },
    },
    async (_req, reply) => {
      const state = readDemoState(app.env.AURORA_DEMO_STATE);
      if (!state) {
        return reply.status(404).send({
          status: 'no_first_run_state',
          message:
            'No first-run handoff file. The bootstrap container either never wrote one, has been acknowledged, or this is not a development install.',
        });
      }
      // We deliberately return ONLY the fields the dashboard wizard needs.
      // Don't leak demo password / hashes etc.
      return reply.send({
        status: 'ready',
        workspace: { id: state.workspaceId, slug: state.workspaceSlug },
        owner: { id: state.ownerUserId, email: state.ownerEmail },
        sessionToken: state.sessionToken,
        sessionExpiresAt: state.sessionExpiresAt,
        project: { id: state.projectId },
        apiKey: { id: state.apiKeyId, prefix: state.apiKeyPrefix, raw: state.apiKeyRaw },
        room: { id: state.roomId },
        webhookEndpointId: state.webhookEndpointId,
        createdAt: state.createdAt,
      });
    },
  );

  app.post(
    '/v1/first-run/dismiss',
    {
      schema: {
        tags: ['system'],
        summary: 'Acknowledge the first-run handoff so it stops being offered.',
        response: { 200: z.object({ dismissed: z.boolean() }) },
      },
    },
    async () => {
      const path = app.env.AURORA_DEMO_STATE;
      if (existsSync(path)) {
        try {
          unlinkSync(path);
        } catch {
          /* best-effort */
        }
      }
      return { dismissed: true };
    },
  );
};
