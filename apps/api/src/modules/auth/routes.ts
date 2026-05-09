/**
 * Auth skeleton — Phase 0/0.5.
 * Just enough endpoints to prove the auth pipeline (DB → password → JWT) end-to-end.
 * Workspace/project management lands in Phase 1.
 */
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifyToken,
  type SessionClaims,
} from '@aurora/auth-core';
import { schema } from '@aurora/db';
import { ConflictError, UnauthorizedError } from '@aurora/shared';
import { eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

const SESSION_TTL_S = 60 * 60 * 12; // 12h

const authResponse = z.object({
  token: z.string(),
  expiresIn: z.number().int(),
  user: z.object({ id: z.string().uuid(), email: z.string().email() }),
  workspace: z.object({ id: z.string().uuid(), slug: z.string().optional() }),
});

const meResponse = z.object({
  userId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  cls: z.string(),
});

const registerBody = z.object({
  email: z.string().email(),
  password: z.string().min(12),
  displayName: z.string().min(1).max(120).optional(),
  workspaceSlug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'lowercase letters, numbers, hyphens'),
  workspaceName: z.string().min(1).max(120),
});

const loginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  // -------- POST /v1/auth/register --------
  app.post(
    '/register',
    {
      schema: {
        tags: ['auth'],
        summary: 'Create a workspace + owner user.',
        body: registerBody,
        response: { 200: authResponse, 409: z.any() },
      },
    },
    async (req) => {
      const { email, password, displayName, workspaceSlug, workspaceName } = req.body;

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
        { secret: app.env.JWT_SECRET, ttl: SESSION_TTL_S, audience: 'aurora-dashboard' },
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
        tags: ['auth'],
        summary: 'Exchange email + password for a session JWT.',
        body: loginBody,
        response: { 200: authResponse, 401: z.any() },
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

      const [membership] = await app.db
        .select({ workspaceId: schema.workspaceMembers.workspaceId })
        .from(schema.workspaceMembers)
        .where(eq(schema.workspaceMembers.userId, user.id))
        .limit(1);

      if (!membership) throw new UnauthorizedError('no_workspace');

      const token = await signSessionToken(
        { sub: user.id, workspaceId: membership.workspaceId },
        { secret: app.env.JWT_SECRET, ttl: SESSION_TTL_S, audience: 'aurora-dashboard' },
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
  app.get(
    '/me',
    {
      schema: {
        tags: ['auth'],
        summary: 'Return the calling user identity (session JWT required).',
        security: [{ bearerAuth: [] }],
        response: { 200: meResponse, 401: z.any() },
      },
    },
    async (req) => {
      const auth = req.headers.authorization;
      if (!auth?.startsWith('Bearer ')) throw new UnauthorizedError('missing_token');
      const token = auth.slice('Bearer '.length);
      let claims: SessionClaims;
      try {
        claims = await verifyToken<SessionClaims>(token, app.env.JWT_SECRET, {
          audience: 'aurora-dashboard',
        });
      } catch {
        throw new UnauthorizedError('invalid_token');
      }
      if (claims.cls !== 'session') throw new UnauthorizedError('wrong_token_class');
      return { userId: claims.sub, workspaceId: claims.workspaceId, cls: claims.cls };
    },
  );
};
