/**
 * /v1/projects/:projectId/api-keys — issue, list, revoke API keys.
 * Session-authenticated; project must belong to the caller's workspace.
 *
 * The plaintext secret is returned ONCE on creation. Subsequent reads
 * show only the prefix.
 */
import { generateApiKey, type ApiScope, API_SCOPES } from '@aurora/auth-core';
import { schema } from '@aurora/db';
import { ForbiddenError, NotFoundError } from '@aurora/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const apiKeySummary = z.object({
  id: z.string().uuid(),
  prefix: z.string(),
  scopes: z.array(z.string()),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
});

const apiKeyCreated = apiKeySummary.extend({
  /** Shown ONCE — never persisted in plaintext. */
  raw: z.string(),
});

const scopeSchema = z.enum(API_SCOPES as readonly [ApiScope, ...ApiScope[]]);

export const apiKeysRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---- POST :projectId/api-keys ----
  app.post(
    '/:projectId/api-keys',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['api-keys'],
        summary: 'Issue a new API key (raw secret returned ONCE).',
        security: [{ bearerAuth: [] }],
        params: z.object({ projectId: z.string().uuid() }),
        body: z.object({
          scopes: z.array(scopeSchema).min(1),
          env: z.enum(['live', 'test']).default('live'),
        }),
        response: { 200: apiKeyCreated },
      },
    },
    async (req) => {
      const session = req.session!;
      await assertProjectInWorkspace(app, req.params.projectId, session.workspaceId);

      const generated = await generateApiKey(req.body.env);
      const [row] = await app.db
        .insert(schema.apiKeys)
        .values({
          projectId: req.params.projectId,
          prefix: generated.prefix,
          hash: generated.hash,
          scopes: req.body.scopes,
        })
        .returning();
      return {
        ...summarize(row!),
        raw: generated.raw,
      };
    },
  );

  // ---- GET :projectId/api-keys ----
  app.get(
    '/:projectId/api-keys',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['api-keys'],
        summary: 'List active API keys for a project.',
        security: [{ bearerAuth: [] }],
        params: z.object({ projectId: z.string().uuid() }),
        response: { 200: z.array(apiKeySummary) },
      },
    },
    async (req) => {
      const session = req.session!;
      await assertProjectInWorkspace(app, req.params.projectId, session.workspaceId);
      const rows = await app.db
        .select()
        .from(schema.apiKeys)
        .where(
          and(eq(schema.apiKeys.projectId, req.params.projectId), isNull(schema.apiKeys.revokedAt)),
        );
      return rows.map(summarize);
    },
  );

  // ---- DELETE :projectId/api-keys/:id (revoke) ----
  app.delete(
    '/:projectId/api-keys/:id',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['api-keys'],
        summary: 'Revoke an API key.',
        security: [{ bearerAuth: [] }],
        params: z.object({ projectId: z.string().uuid(), id: z.string().uuid() }),
        response: { 200: z.object({ id: z.string().uuid(), revokedAt: z.string() }) },
      },
    },
    async (req) => {
      const session = req.session!;
      await assertProjectInWorkspace(app, req.params.projectId, session.workspaceId);
      const [row] = await app.db
        .update(schema.apiKeys)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(schema.apiKeys.id, req.params.id),
            eq(schema.apiKeys.projectId, req.params.projectId),
            isNull(schema.apiKeys.revokedAt),
          ),
        )
        .returning({
          id: schema.apiKeys.id,
          prefix: schema.apiKeys.prefix,
          revokedAt: schema.apiKeys.revokedAt,
        });
      if (!row) throw new NotFoundError('api_key_not_found_or_already_revoked');
      // Drop the cache entry so the next request goes through DB and sees revocation.
      await app.redis.del(`aurora:apikey:${row.prefix}`);
      return { id: row.id, revokedAt: row.revokedAt!.toISOString() };
    },
  );
};

async function assertProjectInWorkspace(
  app: FastifyInstance,
  projectId: string,
  workspaceId: string,
) {
  const [row] = await app.db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(and(eq(schema.projects.id, projectId), eq(schema.projects.workspaceId, workspaceId)))
    .limit(1);
  if (!row) throw new ForbiddenError('project_not_in_workspace');
}

function summarize(row: typeof schema.apiKeys.$inferSelect) {
  return {
    id: row.id,
    prefix: row.prefix,
    scopes: row.scopes,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}
