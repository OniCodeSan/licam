/**
 * Typed error surface for the Aurora SDK.
 *
 * Why typed errors:
 *   - the embed UX maps `code` to a user-readable string and a corrective
 *     action ("retry now" vs "ask backend for new token")
 *   - app code does `instanceof AuroraError` once and then switches on
 *     `.code` rather than parsing message strings
 *   - error messages are stable across SDK minors; codes are part of the
 *     public contract
 *
 * Codes follow the same pattern as the API (snake_case) so the same
 * vocabulary works on both sides of the wire.
 */

export type AuroraErrorCode =
  | 'aurora.destroyed'
  | 'aurora.not_connected'
  | 'aurora.connect_failed'
  | 'aurora.connect_error'
  | 'aurora.connect_timeout'
  | 'aurora.token_required'
  | 'aurora.token_expired'
  | 'aurora.token_refresh_failed'
  | 'aurora.malformed_ack'
  | 'aurora.ack_timeout'
  | 'aurora.chat_send_failed'
  | 'aurora.moderation_failed'
  | 'aurora.api_error';

export interface AuroraErrorContext {
  /** Underlying cause (network error, server error, …) when applicable. */
  cause?: unknown;
  /** Where in the SDK the error was raised (debugging only). */
  source?: string;
  /** Server-supplied error code if this came from an HTTP response. */
  serverCode?: string;
  /** HTTP status if this came from an HTTP response. */
  status?: number;
  /** Optional request id for correlation against API logs. */
  requestId?: string;
}

export class AuroraError extends Error {
  readonly code: AuroraErrorCode;
  readonly context: AuroraErrorContext;
  constructor(code: AuroraErrorCode, message: string, context: AuroraErrorContext = {}) {
    super(message);
    this.name = 'AuroraError';
    this.code = code;
    this.context = context;
  }
}

/** Convenience constructors so call-sites stay terse. */
export const Errors = {
  destroyed: (): AuroraError =>
    new AuroraError('aurora.destroyed', 'AuroraRoom has been destroyed'),
  notConnected: (): AuroraError =>
    new AuroraError(
      'aurora.not_connected',
      'Aurora room is not connected — call connect() first or wait for state="connected"',
    ),
  tokenRequired: (): AuroraError =>
    new AuroraError(
      'aurora.token_required',
      'no tokenProvider supplied and no inline token — pass `token` or `tokenProvider`',
    ),
  connectTimeout: (ms: number): AuroraError =>
    new AuroraError(
      'aurora.connect_timeout',
      `gave up waiting for Aurora to accept the connection after ${ms}ms`,
    ),
  connectFailed: (cause: unknown): AuroraError =>
    new AuroraError('aurora.connect_failed', describeCause(cause), { cause }),
  connectError: (cause: unknown): AuroraError =>
    new AuroraError('aurora.connect_error', describeCause(cause), { cause }),
  ackTimeout: (op: string): AuroraError =>
    new AuroraError('aurora.ack_timeout', `${op}: server did not ack within 5s`),
  malformedAck: (op: string): AuroraError =>
    new AuroraError('aurora.malformed_ack', `${op}: server returned a malformed ack`),
  chatSendFailed: (serverCode: string): AuroraError =>
    new AuroraError('aurora.chat_send_failed', `chat:send failed: ${serverCode}`, { serverCode }),
  moderationFailed: (serverCode: string): AuroraError =>
    new AuroraError('aurora.moderation_failed', `moderation rejected: ${serverCode}`, {
      serverCode,
    }),
  apiError: (path: string, status: number, body: string, requestId?: string): AuroraError =>
    new AuroraError('aurora.api_error', `aurora ${path} failed: ${status} ${body.slice(0, 200)}`, {
      status,
      requestId,
    }),
} as const;

function describeCause(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === 'string') return cause;
  try {
    return JSON.stringify(cause).slice(0, 200);
  } catch {
    return 'unknown cause';
  }
}
