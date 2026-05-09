/**
 * Aurora Realtime — API entrypoint.
 * Bootstrap, signal handling, graceful shutdown. App wiring is in `app.ts`.
 * Realtime gateway attaches to the same HTTP server after Fastify is ready.
 */
import { loadEnv } from '@aurora/shared';
import { buildApp } from './app.js';
import { mountRealtimeGateway } from './modules/live/gateway.js';

async function main() {
  const env = loadEnv();
  const app = await buildApp(env);

  try {
    await app.listen({ host: '0.0.0.0', port: env.API_PORT });
  } catch (err) {
    app.log.fatal({ err }, 'failed to start');
    process.exit(1);
  }

  const gateway = mountRealtimeGateway({
    http: app.server,
    db: app.db,
    redis: app.redis,
    eventBus: app.eventBus,
    eventStore: app.eventStore,
    idempotency: app.idempotency,
    jwtSecret: env.JWT_SECRET,
    logger: app.log,
  });

  app.log.info('realtime gateway mounted at /realtime');

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    try {
      await gateway.shutdown();
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    app.log.error({ reason }, 'unhandledRejection');
  });
  process.on('uncaughtException', (err) => {
    app.log.fatal({ err }, 'uncaughtException');
    process.exit(1);
  });
}

main().catch((err) => {
  console.error('bootstrap failed', err);
  process.exit(1);
});
