/**
 * Customer webhook subscription CRUD.
 * Sits under `/v1/projects/:projectId/webhooks` so it shares auth + project
 * scoping with api-keys.
 *
 * The signing secret is generated server-side and shown ONCE on creation.
 */
import { randomBytes } from 'node:crypto';
import { schema } from '@aurora/db';
import { ForbiddenError, NotFoundError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const webhookSummary = z.object({
  id: z.string().uuid(),
  url: z.string().url(),
  events: z.array(z.string()),
  active: z.boolean(),
  createdAt: z.string(),
});

const webhookCreated = webhookSummary.extend({
  /** Returned ONCE — never re-shown. */
  secret: z.string(),
});

export const webhooksRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---- POST /v1/projects/:projectId/webhooks ----
  app.post(
    '/:projectId/webhooks',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['webhooks'],
        summary: 'Create a webhook subscription.',
        security: [{ bearerAuth: [] }],
        params: z.object({ projectId: z.string().uuid() }),
        body: z.object({
          url: z.string().url(),
          events: z.array(z.string().min(1)).min(1),
        }),
        response: { 200: webhookCreated },
      },
    },
    async (req) => {
      const session = req.session!;
      await assertProjectInWorkspace(app, req.params.projectId, session.workspaceId);

      const secret = `whsec_${randomBytes(32).toString('hex')}`;
      const [row] = await app.db
        .insert(schema.webhookEndpoints)
        .values({
          projectId: req.params.projectId,
          url: req.body.url,
          secret,
          events: req.body.events,
        })
        .returning();
      return { ...summarize(row!), secret };
    },
  );

  // ---- GET /v1/projects/:projectId/webhooks ----
  app.get(
    '/:projectId/webhooks',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['webhooks'],
        summary: 'List active webhook subscriptions.',
        security: [{ bearerAuth: [] }],
        params: z.object({ projectId: z.string().uuid() }),
        response: { 200: z.array(webhookSummary) },
      },
    },
    async (req) => {
      const session = req.session!;
      await assertProjectInWorkspace(app, req.params.projectId, session.workspaceId);
      const rows = await app.db
        .select()
        .from(schema.webhookEndpoints)
        .where(eq(schema.webhookEndpoints.projectId, req.params.projectId));
      return rows.map(summarize);
    },
  );

  // ---- DELETE /v1/projects/:projectId/webhooks/:id ----
  app.delete(
    '/:projectId/webhooks/:id',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['webhooks'],
        summary: 'Deactivate a webhook subscription.',
        security: [{ bearerAuth: [] }],
        params: z.object({ projectId: z.string().uuid(), id: z.string().uuid() }),
        response: { 200: z.object({ id: z.string().uuid() }), 404: z.any() },
      },
    },
    async (req) => {
      const session = req.session!;
      await assertProjectInWorkspace(app, req.params.projectId, session.workspaceId);
      const [row] = await app.db
        .update(schema.webhookEndpoints)
        .set({ active: false })
        .where(
          and(
            eq(schema.webhookEndpoints.id, req.params.id),
            eq(schema.webhookEndpoints.projectId, req.params.projectId),
            eq(schema.webhookEndpoints.active, true),
          ),
        )
        .returning({ id: schema.webhookEndpoints.id });
      if (!row) throw new NotFoundError('webhook_not_found_or_inactive');
      return { id: row.id };
    },
  );
};

async function assertProjectInWorkspace(
  app: FastifyInstance,
  projectId: string,
  workspaceId: string,
): Promise<void> {
  const [row] = await app.db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(and(eq(schema.projects.id, projectId), eq(schema.projects.workspaceId, workspaceId)))
    .limit(1);
  if (!row) throw new ForbiddenError('project_not_in_workspace');
}

function summarize(row: typeof schema.webhookEndpoints.$inferSelect) {
  return {
    id: row.id,
    url: row.url,
    events: row.events,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
  };
}
