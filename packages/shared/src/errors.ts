/**
 * Domain error hierarchy + standardized serialization.
 * Every thrown error in the platform should map to one of these so the API
 * layer can translate them into stable HTTP responses + error codes.
 *
 * `serializeError` is the canonical wire shape — used by:
 *   - Fastify error handler (HTTP responses)
 *   - webhook delivery payloads
 *   - structured log records
 */

export interface SerializedError {
  error: string;
  message: string;
  statusCode: number;
  details?: unknown;
  requestId?: string;
  correlationId?: string;
  /**
   * Actionable remediation block (when the error has a known recipe).
   * Dashboards / inspector UIs render `commands` as copy-clickable.
   */
  remediation?: {
    summary: string;
    commands?: string[];
    docsUrl?: string;
  };
}

export class AuroraError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: string, message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.name = 'AuroraError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends AuroraError {
  constructor(message: string, details?: unknown) {
    super('validation_error', message, 400, details);
    this.name = 'ValidationError';
  }
}

export class UnauthorizedError extends AuroraError {
  constructor(message = 'Unauthorized') {
    super('unauthorized', message, 401);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends AuroraError {
  constructor(message = 'Forbidden') {
    super('forbidden', message, 403);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends AuroraError {
  constructor(message = 'Not found') {
    super('not_found', message, 404);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends AuroraError {
  constructor(message: string, details?: unknown) {
    super('conflict', message, 409, details);
    this.name = 'ConflictError';
  }
}

export class RateLimitedError extends AuroraError {
  constructor(message = 'Too many requests') {
    super('rate_limited', message, 429);
    this.name = 'RateLimitedError';
  }
}

export interface SerializeContext {
  requestId?: string;
  correlationId?: string;
  /** When false (default), unknown errors are scrubbed to "Internal server error". */
  exposeInternal?: boolean;
}

import { remediationFor } from './remediation.js';

export function serializeError(err: unknown, ctx: SerializeContext = {}): SerializedError {
  if (err instanceof AuroraError) {
    return {
      error: err.code,
      message: err.message,
      statusCode: err.statusCode,
      details: err.details,
      requestId: ctx.requestId,
      correlationId: ctx.correlationId,
      remediation: remediationFor(err.code),
    };
  }
  // Fastify-style errors carry statusCode.
  const e = err as { statusCode?: number; code?: string; message?: string };
  if (typeof e.statusCode === 'number' && typeof e.message === 'string') {
    return {
      error: e.code ?? 'http_error',
      message: e.message,
      statusCode: e.statusCode,
      requestId: ctx.requestId,
      correlationId: ctx.correlationId,
      remediation: remediationFor(e.code),
    };
  }
  return {
    error: 'internal_error',
    message: ctx.exposeInternal && err instanceof Error ? err.message : 'Internal server error',
    statusCode: 500,
    requestId: ctx.requestId,
    correlationId: ctx.correlationId,
  };
}
