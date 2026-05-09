/**
 * Entitlements + feature gating preHandlers.
 *
 * Two surfaces:
 *   - `request.entitlements` — lazily-resolved snapshot for the current
 *     authenticated tenant (via apiKey.projectId or session.workspaceId).
 *   - `request.requireFeature('chat')` — throws ForbiddenError if the
 *     resolved feature flag is off.
 *
 * The lazy resolver is async, so call sites await it. We avoid a
 * preHandler that always resolves (would add a DB hit even on routes
 * that never check entitlements).
 */
import { ForbiddenError, type FeatureFlags, type WorkspaceEntitlements } from '@aurora/shared';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { EntitlementsService } from '../modules/platform/entitlements-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    entitlements: EntitlementsService;
  }
  interface FastifyRequest {
    /** Resolve entitlements for the current tenant. Cached per-request. */
    getEntitlements: () => Promise<WorkspaceEntitlements>;
    requireFeature: (key: keyof FeatureFlags) => Promise<void>;
  }
}

export const entitlementsPlugin = fp(async (app) => {
  const service = new EntitlementsService(app.db);
  app.decorate('entitlements', service);

  app.decorateRequest('getEntitlements', async function (this: FastifyRequest) {
    // Per-request memo so multiple feature checks share a single lookup.
    type Cached = { _entCache?: WorkspaceEntitlements };
    const memo = this as unknown as Cached;
    if (memo._entCache) return memo._entCache;
    const projectId = this.apiKey?.projectId;
    const workspaceId = this.session?.workspaceId;
    let ent: WorkspaceEntitlements;
    if (projectId) ent = await service.forProject(projectId);
    else if (workspaceId) ent = await service.forWorkspace(workspaceId);
    else throw new ForbiddenError('no_tenant_for_entitlements');
    memo._entCache = ent;
    return ent;
  });

  app.decorateRequest(
    'requireFeature',
    async function (this: FastifyRequest, key: keyof FeatureFlags) {
      const ent = await this.getEntitlements();
      const v = ent.features[key];
      const enabled = typeof v === 'boolean' ? v : typeof v === 'number' ? v > 0 : Boolean(v);
      if (!enabled) {
        throw new ForbiddenError(`feature_disabled:${String(key)}`);
      }
    },
  );
});
