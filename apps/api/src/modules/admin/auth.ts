/**
 * Admin authentication.
 *
 * Operator endpoints sit behind a single shared secret (`ADMIN_API_KEY`).
 * Different from the per-project `ak_live_…` keys: admin keys span the
 * cluster and grant full read/write across every workspace.
 *
 * In production these endpoints MUST be additionally gated at the LB
 * (allowlist VPC IPs, mTLS, etc.) — the shared key is a defence in depth.
 */
import { timingSafeEqual } from 'node:crypto';
import { UnauthorizedError } from '@aurora/shared';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import fp from 'fastify-plugin';

declare module 'fastify' {
  interface FastifyInstance {
    requireAdmin: preHandlerHookHandler;
  }
}

export const adminAuthPlugin = fp(async (app) => {
  const expected = app.env.ADMIN_API_KEY;
  const handler: preHandlerHookHandler = (req: FastifyRequest, _reply, done) => {
    if (!expected || expected.length < 16) {
      done(new UnauthorizedError('admin_disabled'));
      return;
    }
    const presented = req.headers['x-admin-key'];
    if (typeof presented !== 'string' || presented.length === 0) {
      done(new UnauthorizedError('missing_admin_key'));
      return;
    }
    const a = Buffer.from(presented);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      done(new UnauthorizedError('invalid_admin_key'));
      return;
    }
    done();
  };
  app.decorate('requireAdmin', handler);
});
