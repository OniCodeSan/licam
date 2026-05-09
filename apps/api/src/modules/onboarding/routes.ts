/**
 * Onboarding wizard endpoints.
 *
 * Goal: time-to-first-room < 5 minutes. The flow:
 *   1. POST /v1/auth/register             — workspace + owner user
 *   2. POST /v1/onboarding/quickstart     — first project + API key + room
 *   3. GET  /v1/onboarding/snippets/:lang — copy-pasteable code
 *   4. GET  /v1/onboarding/status         — progress for a guided UI
 *
 * The quickstart endpoint is idempotent on (workspaceId, projectName) — a
 * second call returns the same project. The API key it returns is brand
 * new each time (we can't recover plaintext from existing rows).
 */
import { generateApiKey, signSessionToken } from '@aurora/auth-core';
import { schema } from '@aurora/db';
import { ForbiddenError } from '@aurora/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const SESSION_TTL_S = 60 * 60 * 12;

export const onboardingRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------- POST /v1/onboarding/quickstart ----------
  app.post(
    '/quickstart',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['onboarding'],
        summary: 'Bootstrap a project + API key + sample room.',
        body: z.object({
          projectName: z.string().min(1).max(120).default('Default'),
          roomExternalId: z.string().min(1).max(120).default('hello-room'),
        }),
        response: {
          200: z.object({
            project: z.object({ id: z.string().uuid(), name: z.string() }),
            apiKey: z.object({
              id: z.string().uuid(),
              prefix: z.string(),
              raw: z.string(),
              scopes: z.array(z.string()),
            }),
            room: z.object({ id: z.string().uuid(), externalId: z.string().nullable() }),
          }),
        },
      },
    },
    async (req) => {
      const { projectName, roomExternalId } = req.body;
      const workspaceId = req.session!.workspaceId;

      // Project: idempotent by (workspaceId, name) for the wizard.
      let [project] = await app.db
        .select()
        .from(schema.projects)
        .where(
          and(eq(schema.projects.workspaceId, workspaceId), eq(schema.projects.name, projectName)),
        )
        .limit(1);
      if (!project) {
        const [created] = await app.db
          .insert(schema.projects)
          .values({ workspaceId, name: projectName, env: 'live' })
          .returning();
        project = created!;
      }

      // API key — always create a new one so the user always sees a usable raw secret.
      const generated = await generateApiKey('live');
      const [keyRow] = await app.db
        .insert(schema.apiKeys)
        .values({
          projectId: project.id,
          prefix: generated.prefix,
          hash: generated.hash,
          scopes: ['rooms:write', 'rooms:read', 'live:write', 'live:read', 'recordings:write'],
        })
        .returning();

      // Sample room — idempotent by (projectId, externalId).
      let [room] = await app.db
        .select()
        .from(schema.rooms)
        .where(
          and(eq(schema.rooms.projectId, project.id), eq(schema.rooms.externalId, roomExternalId)),
        )
        .limit(1);
      if (!room) {
        const [created] = await app.db
          .insert(schema.rooms)
          .values({
            projectId: project.id,
            externalId: roomExternalId,
            visibility: 'public',
            status: 'live',
          })
          .returning();
        room = created!;
      }

      return {
        project: { id: project.id, name: project.name },
        apiKey: {
          id: keyRow!.id,
          prefix: keyRow!.prefix,
          raw: generated.raw,
          scopes: keyRow!.scopes,
        },
        room: { id: room.id, externalId: room.externalId },
      };
    },
  );

  // ---------- GET /v1/onboarding/status ----------
  app.get(
    '/status',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['onboarding'],
        summary: 'Onboarding progress (which steps are complete).',
        response: {
          200: z.object({
            hasProject: z.boolean(),
            hasApiKey: z.boolean(),
            hasRoom: z.boolean(),
            hasFirstSession: z.boolean(),
            hasWebhookEndpoint: z.boolean(),
          }),
        },
      },
    },
    async (req) => {
      const workspaceId = req.session!.workspaceId;
      const [proj] = await app.db
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .where(eq(schema.projects.workspaceId, workspaceId))
        .limit(1);
      if (!proj) {
        return {
          hasProject: false,
          hasApiKey: false,
          hasRoom: false,
          hasFirstSession: false,
          hasWebhookEndpoint: false,
        };
      }
      const [k] = await app.db
        .select({ id: schema.apiKeys.id })
        .from(schema.apiKeys)
        .where(and(eq(schema.apiKeys.projectId, proj.id), isNull(schema.apiKeys.revokedAt)))
        .limit(1);
      const [room] = await app.db
        .select({ id: schema.rooms.id })
        .from(schema.rooms)
        .where(eq(schema.rooms.projectId, proj.id))
        .limit(1);
      const [session] = room
        ? await app.db
            .select({ id: schema.liveSessions.id })
            .from(schema.liveSessions)
            .where(eq(schema.liveSessions.roomId, room.id))
            .limit(1)
        : [];
      const [hook] = await app.db
        .select({ id: schema.webhookEndpoints.id })
        .from(schema.webhookEndpoints)
        .where(eq(schema.webhookEndpoints.projectId, proj.id))
        .limit(1);
      return {
        hasProject: Boolean(proj),
        hasApiKey: Boolean(k),
        hasRoom: Boolean(room),
        hasFirstSession: Boolean(session),
        hasWebhookEndpoint: Boolean(hook),
      };
    },
  );

  // ---------- GET /v1/onboarding/snippets/:lang ----------
  app.get(
    '/snippets/:lang',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['onboarding'],
        summary: 'Copy-pasteable integration snippet for a chosen environment.',
        params: z.object({
          lang: z.enum(['html', 'react', 'node', 'curl']),
        }),
        querystring: z.object({
          apiKeyPrefix: z.string().min(3).max(40),
          roomId: z.string().uuid().optional(),
          identity: z.string().min(1).max(120).default('viewer-1'),
        }),
        response: {
          200: z.object({
            lang: z.string(),
            filename: z.string(),
            snippet: z.string(),
          }),
        },
      },
    },
    async (req) => {
      const { lang } = req.params;
      const { apiKeyPrefix, roomId, identity } = req.query;
      const proto = req.headers['x-forwarded-proto'];
      const baseUrl =
        typeof proto === 'string' && proto.length > 0
          ? `${proto}://${req.headers.host}`
          : `${req.protocol}://${req.headers.host}`;
      return renderSnippet({ lang, baseUrl, apiKeyPrefix, roomId, identity });
    },
  );

  // ---------- POST /v1/onboarding/refresh-session ----------
  // Convenience: re-mint the session JWT after a workspace plan change so
  // the SDK picks up new entitlements without a logout.
  app.post(
    '/refresh-session',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['onboarding'],
        summary: 'Re-mint the session token (e.g. after a plan change).',
        response: {
          200: z.object({ token: z.string(), expiresIn: z.number().int() }),
        },
      },
    },
    async (req) => {
      // Verify membership still holds.
      const [m] = await app.db
        .select({ workspaceId: schema.workspaceMembers.workspaceId })
        .from(schema.workspaceMembers)
        .where(
          and(
            eq(schema.workspaceMembers.userId, req.session!.userId),
            eq(schema.workspaceMembers.workspaceId, req.session!.workspaceId),
          ),
        )
        .limit(1);
      if (!m) throw new ForbiddenError('not_a_workspace_member');
      const token = await signSessionToken(
        { sub: req.session!.userId, workspaceId: req.session!.workspaceId },
        { secret: app.env.JWT_SECRET, ttl: SESSION_TTL_S, audience: 'aurora-dashboard' },
      );
      return { token, expiresIn: SESSION_TTL_S };
    },
  );
};

interface SnippetInput {
  lang: 'html' | 'react' | 'node' | 'curl';
  baseUrl: string;
  apiKeyPrefix: string;
  roomId?: string;
  identity: string;
}

function renderSnippet(i: SnippetInput): { lang: string; filename: string; snippet: string } {
  const apiKey = `${i.apiKeyPrefix}_REDACTED_REPLACE_ME`;
  switch (i.lang) {
    case 'html':
      return {
        lang: 'html',
        filename: 'index.html',
        snippet: `<!doctype html>
<html>
  <body>
    <div id="aurora-room"></div>
    <script type="module">
      import { AuroraRoom } from 'https://esm.sh/@aurora/sdk-js';
      const room = new AuroraRoom({
        apiBase: '${i.baseUrl}',
        roomId: '${i.roomId ?? 'YOUR_ROOM_ID'}',
        identity: '${i.identity}',
        // In production: mint short-lived embed tokens server-side.
        apiKey: '${apiKey}',
      });
      await room.connect();
      room.on('chat', (msg) => console.log('chat', msg));
    </script>
  </body>
</html>`,
      };
    case 'react':
      return {
        lang: 'react',
        filename: 'App.tsx',
        snippet: `import { AuroraProvider, RealtimeRoom, useChat } from '@aurora/sdk-react';

export default function App() {
  return (
    <AuroraProvider apiBase="${i.baseUrl}" apiKey="${apiKey}">
      <RealtimeRoom roomId="${i.roomId ?? 'YOUR_ROOM_ID'}" identity="${i.identity}">
        <ChatPane />
      </RealtimeRoom>
    </AuroraProvider>
  );
}

function ChatPane() {
  const { messages, sendMessage } = useChat();
  return (
    <div>
      {messages.map((m) => <div key={m.id}>{m.identity}: {m.body}</div>)}
      <button onClick={() => sendMessage('hello world')}>send</button>
    </div>
  );
}`,
      };
    case 'node':
      return {
        lang: 'node',
        filename: 'mint-token.ts',
        snippet: `import { signEmbedToken } from '@aurora/auth-core';

const token = await signEmbedToken(
  { sub: '${i.identity}', roomId: '${i.roomId ?? 'YOUR_ROOM_ID'}' },
  {
    secret: process.env.AURORA_JWT_SECRET!, // shared with the API
    ttl: 300,
    audience: 'aurora-embed',
  },
);
console.log(token);
`,
      };
    case 'curl':
      return {
        lang: 'curl',
        filename: 'create-room.sh',
        snippet: `curl -X POST '${i.baseUrl}/v1/rooms' \\
  -H 'X-API-Key: ${apiKey}' \\
  -H 'Content-Type: application/json' \\
  -d '{
    "externalId": "${i.roomId ?? 'hello-room'}",
    "visibility": "public",
    "status": "live"
  }'
`,
      };
  }
}
