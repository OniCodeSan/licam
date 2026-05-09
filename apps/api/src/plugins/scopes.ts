/**
 * API key scope verification.
 *
 * Routes opt in via `request.requireScope('rooms:write')` (or wrap in a
 * route-level preHandler). The plugin assumes `request.apiKey` was already
 * populated by the auth middleware (attached in Phase 1 when API-key auth
 * lands). Phase 0.5 ships the helper so the routes have a clean primitive
 * to call.
 */
import { hasScope, type ApiScope } from '@aurora/auth-core';
import { ForbiddenError, UnauthorizedError } from '@aurora/shared';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

declare module 'fastify' {
  interface FastifyRequest {
    apiKey?: { id: string; projectId: string; scopes: readonly string[] };
    requireScope: (scope: ApiScope) => void;
  }
}

export const scopesPlugin = fp(async (app) => {
  app.decorateRequest('requireScope', function (this: FastifyRequest, scope: ApiScope) {
    if (!this.apiKey) throw new UnauthorizedError('api_key_required');
    if (!hasScope(this.apiKey.scopes, scope)) {
      throw new ForbiddenError(`missing_scope:${scope}`);
    }
  });
});
