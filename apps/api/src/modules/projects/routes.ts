/**
 * /v1/projects — workspace-scoped CRUD.
 * Session-authenticated; the workspace is taken from the session JWT.
 */
import { schema } from '@aurora/db';
import { ForbiddenError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const projectShape = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  name: z.string(),
  env: z.string(),
  createdAt: z.string(),
});

export const projectsRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---- POST /v1/projects ----
  app.post(
    '/',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['projects'],
        summary: 'Create a project in the current workspace.',
        security: [{ bearerAuth: [] }],
        body: z.object({
          name: z.string().min(1).max(120),
          env: z.enum(['test', 'live']).default('live'),
        }),
        response: { 200: projectShape },
      },
    },
    async (req) => {
      const session = req.session!;
      const [row] = await app.db
        .insert(schema.projects)
        .values({
          workspaceId: session.workspaceId,
          name: req.body.name,
          env: req.body.env,
        })
        .returning();
      return serialize(row!);
    },
  );

  // ---- GET /v1/projects ----
  app.get(
    '/',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['projects'],
        summary: 'List projects in the current workspace.',
        security: [{ bearerAuth: [] }],
        response: { 200: z.array(projectShape) },
      },
    },
    async (req) => {
      const session = req.session!;
      const rows = await app.db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.workspaceId, session.workspaceId));
      return rows.map(serialize);
    },
  );

  // ---- GET /v1/projects/:id ----
  app.get(
    '/:id',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['projects'],
        summary: 'Read one project.',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.string().uuid() }),
        response: { 200: projectShape },
      },
    },
    async (req) => {
      const session = req.session!;
      const [row] = await app.db
        .select()
        .from(schema.projects)
        .where(
          and(
            eq(schema.projects.id, req.params.id),
            eq(schema.projects.workspaceId, session.workspaceId),
          ),
        )
        .limit(1);
      if (!row) throw new ForbiddenError('project_not_in_workspace');
      return serialize(row);
    },
  );
};

function serialize(row: typeof schema.projects.$inferSelect) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    env: row.env,
    createdAt: row.createdAt.toISOString(),
  };
}
