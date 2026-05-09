/**
 * Session-token preHandler.
 *
 * Routes that require a logged-in dashboard user opt in via:
 *   { preHandler: app.requireSession }
 *
 * Populates `request.session = { userId, workspaceId }`.
 */
import { verifyToken, type SessionClaims } from '@aurora/auth-core';
import { UnauthorizedError } from '@aurora/shared';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import fp from 'fastify-plugin';

export interface SessionPrincipal {
  userId: string;
  workspaceId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    session?: SessionPrincipal;
  }
  interface FastifyInstance {
    requireSession: preHandlerHookHandler;
  }
}

export const authSessionPlugin = fp(async (app) => {
  const handler: preHandlerHookHandler = async (req: FastifyRequest) => {
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) throw new UnauthorizedError('missing_session');
    const token = auth.slice('Bearer '.length).trim();
    let claims: SessionClaims;
    try {
      claims = await verifyToken<SessionClaims>(token, app.env.JWT_SECRET, {
        audience: 'aurora-dashboard',
      });
    } catch {
      throw new UnauthorizedError('invalid_session');
    }
    if (claims.cls !== 'session') throw new UnauthorizedError('wrong_token_class');
    req.session = { userId: claims.sub, workspaceId: claims.workspaceId };
  };
  app.decorate('requireSession', handler);
});
