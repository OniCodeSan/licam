/**
 * Domain error hierarchy. Every thrown error in the platform should map to one of these
 * so the API layer can translate them into stable HTTP responses + error codes.
 */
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
