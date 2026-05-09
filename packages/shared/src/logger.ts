import { AsyncLocalStorage } from 'node:async_hooks';
import pino, { type Logger, type LoggerOptions } from 'pino';

/**
 * Shared structured-logger factory. Every service uses this so format,
 * redaction, and timestamp policy stay consistent.
 *
 * Correlation context:
 *   - `correlationStorage` carries a per-request bag (requestId, correlationId,
 *     projectId, etc.) through async boundaries.
 *   - Logger calls automatically pick up these fields via the `mixin` hook.
 *   - This is the foundation for OpenTelemetry trace context later — same
 *     pattern, different keys.
 */

export interface CorrelationContext {
  requestId?: string;
  correlationId?: string;
  projectId?: string;
  userId?: string;
  workspaceId?: string;
  roomId?: string;
}

export const correlationStorage = new AsyncLocalStorage<CorrelationContext>();

export function withCorrelation<T>(ctx: CorrelationContext, fn: () => T): T {
  const merged = { ...(correlationStorage.getStore() ?? {}), ...ctx };
  return correlationStorage.run(merged, fn);
}

export function getCorrelation(): CorrelationContext {
  return correlationStorage.getStore() ?? {};
}

export interface CreateLoggerOptions {
  service: string;
  level?: LoggerOptions['level'];
  /** Pretty output is auto-enabled when NODE_ENV !== 'production'. */
  pretty?: boolean;
}

export function createLogger(opts: CreateLoggerOptions): Logger {
  const isProd = process.env.NODE_ENV === 'production';
  const pretty = opts.pretty ?? !isProd;

  return pino({
    name: opts.service,
    level: opts.level ?? process.env.LOG_LEVEL ?? 'info',
    base: {
      service: opts.service,
      env: process.env.NODE_ENV ?? 'development',
    },
    mixin() {
      const ctx = correlationStorage.getStore();
      return ctx ? { ...ctx } : {};
    },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-api-key"]',
        '*.password',
        '*.token',
        '*.secret',
      ],
      censor: '[REDACTED]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true, singleLine: true, ignore: 'pid,hostname' },
          },
        }
      : {}),
  });
}

export type { Logger };
