/**
 * JWT issuance + verification using `jose` (ESM-native, no Buffer hacks).
 *
 * Token classes:
 *   - session  : dashboard user session
 *   - api      : derived from API key (server-to-server)
 *   - embed    : short-lived, room-scoped browser token
 */
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';

const ISSUER = 'aurora-realtime';

export type TokenClass = 'session' | 'api' | 'embed';

export interface SessionClaims extends JWTPayload {
  cls: 'session';
  /** user id */
  sub: string;
  workspaceId: string;
}

export interface ApiClaims extends JWTPayload {
  cls: 'api';
  /** api_key id */
  sub: string;
  projectId: string;
  scopes: string[];
}

export interface EmbedClaims extends JWTPayload {
  cls: 'embed';
  /** customer-supplied identity */
  sub: string;
  projectId: string;
  roomId: string;
  role: 'host' | 'co_host' | 'viewer' | 'moderator';
}

export type AuroraClaims = SessionClaims | ApiClaims | EmbedClaims;

const enc = (s: string) => new TextEncoder().encode(s);

export interface SignOptions {
  secret: string;
  /** seconds */
  ttl: number;
  audience?: string;
}

export async function signSessionToken(
  claims: Omit<SessionClaims, 'iat' | 'exp' | 'iss' | 'cls'>,
  opts: SignOptions,
): Promise<string> {
  return baseSign({ ...claims, cls: 'session' }, opts);
}

export async function signApiToken(
  claims: Omit<ApiClaims, 'iat' | 'exp' | 'iss' | 'cls'>,
  opts: SignOptions,
): Promise<string> {
  return baseSign({ ...claims, cls: 'api' }, opts);
}

export async function signEmbedToken(
  claims: Omit<EmbedClaims, 'iat' | 'exp' | 'iss' | 'cls'>,
  opts: SignOptions,
): Promise<string> {
  return baseSign({ ...claims, cls: 'embed' }, opts);
}

async function baseSign(claims: JWTPayload & { cls: TokenClass }, opts: SignOptions) {
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${opts.ttl}s`);
  if (opts.audience) jwt.setAudience(opts.audience);
  return jwt.sign(enc(opts.secret));
}

export async function verifyToken<T extends AuroraClaims = AuroraClaims>(
  token: string,
  secret: string,
  opts?: { audience?: string },
): Promise<T> {
  const { payload } = await jwtVerify(token, enc(secret), {
    issuer: ISSUER,
    audience: opts?.audience,
  });
  return payload as T;
}
