/**
 * Per-request correlation context.
 * Wraps every request lifecycle in `withCorrelation` so any logger call —
 * even from deeply nested service code — automatically gets requestId,
 * correlationId, projectId, etc.
 */
import { withCorrelation, type CorrelationContext } from '@aurora/shared';
import fp from 'fastify-plugin';

export const correlationPlugin = fp(async (app) => {
  app.addHook('onRequest', (req, _reply, done) => {
    const ctx: CorrelationContext = {
      requestId: req.id,
      correlationId: (req.headers['x-correlation-id'] as string | undefined) ?? req.id,
    };
    withCorrelation(ctx, () => done());
  });
});
