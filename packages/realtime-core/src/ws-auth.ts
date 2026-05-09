/**
 * WebSocket auth verification.
 *
 * Browsers connecting to Aurora's realtime gateway present an EMBED token:
 *   - JWT signed by the API
 *   - audience = `room:<roomId>`  (prevents cross-room reuse)
 *   - cls = 'embed'
 *   - exp ≤ 5 minutes from issue
 *
 * Replay protection:
 *   - The shared idempotency store reserves the token's `jti` (or `eventId`-
 *     equivalent) the first time it's seen on a connection. Reusing the same
 *     token on a brand-new connection is allowed (it's a refresh-friendly
 *     pattern), but reusing the same `(jti, connectionId)` pair is blocked
 *     to prevent connection hijack via copied tokens.
 */
import { verifyToken, type EmbedClaims } from '@aurora/auth-core';
import type { IdempotencyStore } from '@aurora/shared';
import { UnauthorizedError } from '@aurora/shared';

export interface VerifyWsConnectionInput {
  token: string;
  /** The roomId the connection is trying to enter. */
  expectedRoomId: string;
  /** Stable per-socket id (Socket.IO `socket.id`). */
  connectionId: string;
}

export interface VerifyWsConnectionDeps {
  jwtSecret: string;
  idempotency: IdempotencyStore;
  /** How long to remember `(jti, connectionId)` pairs to defeat replay. */
  replayTtlSeconds?: number;
}

export interface VerifiedWsConnection {
  identity: string;
  projectId: string;
  roomId: string;
  role: EmbedClaims['role'];
  /** Unix-ms of token expiry — caller may schedule re-auth. */
  expiresAtMs: number;
}

export async function verifyWsConnection(
  input: VerifyWsConnectionInput,
  deps: VerifyWsConnectionDeps,
): Promise<VerifiedWsConnection> {
  const audience = `room:${input.expectedRoomId}`;
  let claims: EmbedClaims;
  try {
    claims = await verifyToken<EmbedClaims>(input.token, deps.jwtSecret, { audience });
  } catch {
    throw new UnauthorizedError('invalid_token');
  }

  if (claims.cls !== 'embed') throw new UnauthorizedError('wrong_token_class');
  if (claims.roomId !== input.expectedRoomId) throw new UnauthorizedError('room_mismatch');
  if (typeof claims.exp !== 'number') throw new UnauthorizedError('missing_exp');

  // Replay defense: bind this token to this connection.
  const jti = String(claims.jti ?? `${claims.sub}:${claims.iat}`);
  const ttl = deps.replayTtlSeconds ?? 60 * 10; // 10 min default
  const fresh = await deps.idempotency.acquire(`ws:${jti}:${input.connectionId}`, ttl);
  if (!fresh) throw new UnauthorizedError('replay_detected');

  return {
    identity: claims.sub,
    projectId: claims.projectId,
    roomId: claims.roomId,
    role: claims.role,
    expiresAtMs: claims.exp * 1000,
  };
}
