import pino, { type Logger, type LoggerOptions } from 'pino';

/**
 * Shared structured-logger factory. Every service uses this so format,
 * redaction, and timestamp policy stay consistent.
 *
 * Request-scoped child loggers (with requestId, projectId, etc.) should be
 * spawned via `logger.child({...})` inside the API request lifecycle.
 */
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
