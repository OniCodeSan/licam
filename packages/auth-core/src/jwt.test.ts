import { describe, expect, it } from 'vitest';
import {
  signEmbedToken,
  signSessionToken,
  verifyToken,
  type EmbedClaims,
  type SessionClaims,
} from './jwt.js';

const SECRET = 'a-long-enough-jwt-secret-for-tests';

describe('jwt', () => {
  it('signs + verifies a session token round-trip', async () => {
    const token = await signSessionToken(
      { sub: 'user_1', workspaceId: 'ws_1' },
      { secret: SECRET, ttl: 60 },
    );
    const claims = await verifyToken<SessionClaims>(token, SECRET);
    expect(claims.cls).toBe('session');
    expect(claims.sub).toBe('user_1');
    expect(claims.workspaceId).toBe('ws_1');
    expect(claims.iss).toBe('aurora-realtime');
  });

  it('signs + verifies an embed token with audience', async () => {
    const token = await signEmbedToken(
      {
        sub: 'identity_1',
        projectId: 'prj_1',
        roomId: 'room_1',
        role: 'viewer',
        aud: 'room:room_1',
      },
      { secret: SECRET, ttl: 60, audience: 'room:room_1' },
    );
    const claims = await verifyToken<EmbedClaims>(token, SECRET, { audience: 'room:room_1' });
    expect(claims.cls).toBe('embed');
    expect(claims.role).toBe('viewer');
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await signSessionToken(
      { sub: 'user_1', workspaceId: 'ws_1' },
      { secret: SECRET, ttl: 60 },
    );
    await expect(verifyToken(token, 'wrong-secret-but-long-enough')).rejects.toThrow();
  });

  it('rejects an expired token', async () => {
    const token = await signSessionToken(
      { sub: 'user_1', workspaceId: 'ws_1' },
      { secret: SECRET, ttl: -1 },
    );
    await expect(verifyToken(token, SECRET)).rejects.toThrow();
  });
});
