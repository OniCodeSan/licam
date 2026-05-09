/**
 * Workspace configuration routes.
 *
 * GET  /v1/workspaces/:id/config — current config (lazily defaulted)
 * PATCH /v1/workspaces/:id/config — partial update (admin/owner)
 */
import { schema } from '@aurora/db';
import { ForbiddenError } from '@aurora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { WorkspaceConfigService } from './workspace-config-service.js';

const ParamsSchema = z.object({ workspaceId: z.string().uuid() });

const BrandingSchema = z
  .object({
    logoUrl: z.string().url().optional(),
    primaryColor: z
      .string()
      .regex(/^#?[0-9a-fA-F]{6}$/)
      .optional(),
    accentColor: z
      .string()
      .regex(/^#?[0-9a-fA-F]{6}$/)
      .optional(),
    displayName: z.string().min(1).max(120).optional(),
  })
  .strict();

const EmbedSchema = z
  .object({
    theme: z.enum(['light', 'dark', 'auto']).optional(),
    layout: z.enum(['default', 'compact', 'theater']).optional(),
    customCss: z.string().max(50_000).optional(),
  })
  .strict();

const PatchSchema = z.object({
  branding: BrandingSchema.optional(),
  embed: EmbedSchema.optional(),
  allowedOrigins: z.array(z.string().min(1).max(500)).max(50).optional(),
  embedTokenTtlSeconds: z.number().int().min(60).max(3600).optional(),
  sessionTokenTtlSeconds: z
    .number()
    .int()
    .min(60 * 60)
    .max(7 * 24 * 60 * 60)
    .optional(),
  webhookSigningVersion: z.enum(['v1']).optional(),
});

export const configRoutes: FastifyPluginAsyncZod = async (app) => {
  const service = new WorkspaceConfigService(app.db);
  app.decorate('workspaceConfig', service);

  const requireAdmin = async (workspaceId: string, userId: string): Promise<void> => {
    const [m] = await app.db
      .select({ role: schema.workspaceMembers.role })
      .from(schema.workspaceMembers)
      .where(
        and(
          eq(schema.workspaceMembers.workspaceId, workspaceId),
          eq(schema.workspaceMembers.userId, userId),
        ),
      )
      .limit(1);
    if (!m) throw new ForbiddenError('not_a_workspace_member');
    if (m.role !== 'owner' && m.role !== 'admin') throw new ForbiddenError('insufficient_role');
  };

  const ConfigResponse = z.object({
    workspaceId: z.string(),
    branding: z.record(z.unknown()),
    embed: z.record(z.unknown()),
    allowedOrigins: z.array(z.string()),
    embedTokenTtlSeconds: z.number(),
    sessionTokenTtlSeconds: z.number(),
    webhookSigningVersion: z.string(),
    metadata: z.record(z.unknown()),
  });

  app.get(
    '/:workspaceId/config',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'Workspace configuration (branding, origins, TTLs).',
        params: ParamsSchema,
        response: { 200: ConfigResponse },
      },
    },
    async (req) => {
      const { workspaceId } = req.params;
      // Read access: any member can read.
      const [m] = await app.db
        .select({ role: schema.workspaceMembers.role })
        .from(schema.workspaceMembers)
        .where(
          and(
            eq(schema.workspaceMembers.workspaceId, workspaceId),
            eq(schema.workspaceMembers.userId, req.session!.userId),
          ),
        )
        .limit(1);
      if (!m) throw new ForbiddenError('not_a_workspace_member');
      return service.get(workspaceId) as unknown as z.infer<typeof ConfigResponse>;
    },
  );

  app.patch(
    '/:workspaceId/config',
    {
      preHandler: app.requireSession,
      schema: {
        tags: ['platform'],
        summary: 'Partial update of workspace configuration (admin/owner).',
        params: ParamsSchema,
        body: PatchSchema,
        response: { 200: ConfigResponse },
      },
    },
    async (req) => {
      const { workspaceId } = req.params;
      await requireAdmin(workspaceId, req.session!.userId);
      const updated = await service.update(workspaceId, req.body);
      return updated as unknown as z.infer<typeof ConfigResponse>;
    },
  );
};

declare module 'fastify' {
  interface FastifyInstance {
    workspaceConfig: WorkspaceConfigService;
  }
}
