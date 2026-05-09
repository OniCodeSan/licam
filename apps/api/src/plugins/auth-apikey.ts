/**
 * API-key preHandler.
 *
 * Accepts the key via either header:
 *   X-API-Key: ak_live_…
 *   Authorization: Bearer ak_live_…
 *
 * Populates `request.apiKey = { id, projectId, scopes }`. Routes can then
 * call `request.requireScope('rooms:write')` (provided by scopesPlugin).
 *
 * Verification cost (argon2id) is high. To avoid hitting it on every call,
 * we cache a `(prefix, secret) → { id, projectId, scopes }` map in Redis
 * with a 60s TTL. Prefix lookup itself is indexed in Postgres.
 */
import { parseApiKey, verifyApiKeySecret } from '@aurora/auth-core';
import { schema } from '@aurora/db';
import { UnauthorizedError } from '@aurora/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import fp from 'fastify-plugin';

declare module 'fastify' {
  interface FastifyInstance {
    requireApiKey: preHandlerHookHandler;
  }
}

const CACHE_TTL_S = 60;

export const authApiKeyPlugin = fp(async (app) => {
  const handler: preHandlerHookHandler = async (req: FastifyRequest) => {
    const raw = extractKey(req);
    if (!raw) throw new UnauthorizedError('missing_api_key');

    const parsed = parseApiKey(raw);
    if (!parsed) throw new UnauthorizedError('malformed_api_key');

    // Fast path: cached secret hash + claims for this prefix.
    const cacheKey = `aurora:apikey:${parsed.prefix}`;
    const cached = await app.redis.get(cacheKey);
    if (cached) {
      const entry = JSON.parse(cached) as {
        id: string;
        projectId: string;
        scopes: string[];
        hash: string;
      };
      const ok = await verifyApiKeySecret(parsed.secret, entry.hash);
      if (!ok) throw new UnauthorizedError('invalid_api_key');
      req.apiKey = { id: entry.id, projectId: entry.projectId, scopes: entry.scopes };
      return;
    }

    // Slow path: DB lookup by prefix, argon2 verify, populate cache.
    const [row] = await app.db
      .select({
        id: schema.apiKeys.id,
        projectId: schema.apiKeys.projectId,
        scopes: schema.apiKeys.scopes,
        hash: schema.apiKeys.hash,
      })
      .from(schema.apiKeys)
      .where(and(eq(schema.apiKeys.prefix, parsed.prefix), isNull(schema.apiKeys.revokedAt)))
      .limit(1);

    if (!row) throw new UnauthorizedError('invalid_api_key');
    const ok = await verifyApiKeySecret(parsed.secret, row.hash);
    if (!ok) throw new UnauthorizedError('invalid_api_key');

    await app.redis.set(
      cacheKey,
      JSON.stringify({ id: row.id, projectId: row.projectId, scopes: row.scopes, hash: row.hash }),
      'EX',
      CACHE_TTL_S,
    );

    // Best-effort last-used update; never block the request on it.
    void app.db
      .update(schema.apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(schema.apiKeys.id, row.id))
      .catch((err) => req.log.warn({ err }, 'api_key_last_used_update_failed'));

    req.apiKey = { id: row.id, projectId: row.projectId, scopes: row.scopes };
  };
  app.decorate('requireApiKey', handler);
});

function extractKey(req: FastifyRequest): string | undefined {
  const header = req.headers['x-api-key'];
  if (typeof header === 'string' && header.length > 0) return header;
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ak_')) {
    return auth.slice('Bearer '.length).trim();
  }
  return undefined;
}
