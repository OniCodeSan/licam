/**
 * Auth skeleton — Phase 0.
 * Just enough endpoints to prove the auth pipeline (DB → password → JWT) end-to-end.
 * Workspace/project management lands in Phase 1.
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { schema } from '@aurora/db';
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
} from '@aurora/auth-core';
import { ConflictError, UnauthorizedError } from '@aurora/shared';

export const authRoutes: FastifyPluginAsync = async (app) => {
  const SESSION_TTL_S = 60 * 60 * 12; // 12h

  // -------- POST /v1/auth/register --------
  app.post(
    '/register',
    {
      schema: {
        body: z.object({
          email: z.string().email(),
          password: z.string().min(12),
          displayName: z.string().min(1).max(120).optional(),
          workspaceSlug: z
            .string()
            .min(2)
            .max(64)
            .regex(/^[a-z0-9-]+$/, 'lowercase letters, numbers, hyphens'),
          workspaceName: z.string().min(1).max(120),
        }),
      },
    },
    async (req) => {
      const { email, password, displayName, workspaceSlug, workspaceName } = req.body;

      // Conflict on existing email or slug — caught here rather than relying on a raw DB error.
      const [existingUser] = await app.db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(sql`lower(${schema.users.email}) = lower(${email})`)
        .limit(1);
      if (existingUser) throw new ConflictError('email_taken');

      const [existingWs] = await app.db
        .select({ id: schema.workspaces.id })
        .from(schema.workspaces)
        .where(eq(schema.workspaces.slug, workspaceSlug))
        .limit(1);
      if (existingWs) throw new ConflictError('workspace_slug_taken');

      const passwordHash = await hashPassword(password);

      // Single transaction: create workspace + user + owner membership.
      const result = await app.db.transaction(async (tx) => {
        const [user] = await tx
          .insert(schema.users)
          .values({ email, passwordHash, displayName })
          .returning({ id: schema.users.id, email: schema.users.email });
        const [workspace] = await tx
          .insert(schema.workspaces)
          .values({ slug: workspaceSlug, name: workspaceName })
          .returning({ id: schema.workspaces.id, slug: schema.workspaces.slug });
        await tx.insert(schema.workspaceMembers).values({
          workspaceId: workspace!.id,
          userId: user!.id,
          role: 'owner',
        });
        return { user: user!, workspace: workspace! };
      });

      const token = await signSessionToken(
        { sub: result.user.id, workspaceId: result.workspace.id },
        { secret: app.env.JWT_SECRET, ttl: SESSION_TTL_S },
      );

      return {
        token,
        expiresIn: SESSION_TTL_S,
        user: { id: result.user.id, email: result.user.email },
        workspace: { id: result.workspace.id, slug: result.workspace.slug },
      };
    },
  );

  // -------- POST /v1/auth/login --------
  app.post(
    '/login',
    {
      schema: {
        body: z.object({
          email: z.string().email(),
          password: z.string().min(1),
        }),
      },
    },
    async (req) => {
      const { email, password } = req.body;

      const [user] = await app.db
        .select({
          id: schema.users.id,
          email: schema.users.email,
          passwordHash: schema.users.passwordHash,
        })
        .from(schema.users)
        .where(sql`lower(${schema.users.email}) = lower(${email})`)
        .limit(1);

      if (!user || !user.passwordHash) throw new UnauthorizedError('invalid_credentials');
      const ok = await verifyPassword(password, user.passwordHash);
      if (!ok) throw new UnauthorizedError('invalid_credentials');

      // First workspace this user owns — Phase 1 will add a workspace picker.
      const [membership] = await app.db
        .select({ workspaceId: schema.workspaceMembers.workspaceId })
        .from(schema.workspaceMembers)
        .where(eq(schema.workspaceMembers.userId, user.id))
        .limit(1);

      if (!membership) throw new UnauthorizedError('no_workspace');

      const token = await signSessionToken(
        { sub: user.id, workspaceId: membership.workspaceId },
        { secret: app.env.JWT_SECRET, ttl: SESSION_TTL_S },
      );

      return {
        token,
        expiresIn: SESSION_TTL_S,
        user: { id: user.id, email: user.email },
        workspace: { id: membership.workspaceId },
      };
    },
  );

  // -------- GET /v1/auth/me --------
  app.get('/me', async (req) => {
    await req.jwtVerify();
    const claims = req.user as { sub: string; workspaceId: string; cls: string };
    return {
      userId: claims.sub,
      workspaceId: claims.workspaceId,
      cls: claims.cls,
    };
  });
};
