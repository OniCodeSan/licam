import { signEmbedToken, signSessionToken } from '@aurora/auth-core';
import { InMemoryIdempotencyStore } from '@aurora/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { verifyWsConnection } from './ws-auth.js';

const SECRET = 'a-long-enough-jwt-secret-for-tests';
const ROOM_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';

describe('verifyWsConnection', () => {
  let idempotency: InMemoryIdempotencyStore;

  beforeEach(() => {
    idempotency = new InMemoryIdempotencyStore();
  });

  async function mintEmbed(roomId = ROOM_ID, identity = 'user-1') {
    return signEmbedToken(
      {
        sub: identity,
        projectId: PROJECT_ID,
        roomId,
        role: 'viewer',
        aud: `room:${roomId}`,
      },
      { secret: SECRET, ttl: 60, audience: `room:${roomId}` },
    );
  }

  it('accepts a valid token and binds (jti, connectionId)', async () => {
    const token = await mintEmbed();
    const result = await verifyWsConnection(
      { token, expectedRoomId: ROOM_ID, connectionId: 'sock-1' },
      { jwtSecret: SECRET, idempotency },
    );
    expect(result.identity).toBe('user-1');
    expect(result.roomId).toBe(ROOM_ID);
    expect(result.role).toBe('viewer');
  });

  it('rejects replay on the same (token, connectionId)', async () => {
    const token = await mintEmbed();
    await verifyWsConnection(
      { token, expectedRoomId: ROOM_ID, connectionId: 'sock-1' },
      { jwtSecret: SECRET, idempotency },
    );
    await expect(
      verifyWsConnection(
        { token, expectedRoomId: ROOM_ID, connectionId: 'sock-1' },
        { jwtSecret: SECRET, idempotency },
      ),
    ).rejects.toThrow(/replay_detected/);
  });

  it('allows the SAME token from a NEW connection (refresh-friendly)', async () => {
    const token = await mintEmbed();
    await verifyWsConnection(
      { token, expectedRoomId: ROOM_ID, connectionId: 'sock-1' },
      { jwtSecret: SECRET, idempotency },
    );
    const result = await verifyWsConnection(
      { token, expectedRoomId: ROOM_ID, connectionId: 'sock-2' },
      { jwtSecret: SECRET, idempotency },
    );
    expect(result.identity).toBe('user-1');
  });

  it('rejects when the room URL parameter does not match the audience', async () => {
    const token = await mintEmbed(ROOM_ID);
    const otherRoom = '99999999-9999-9999-9999-999999999999';
    await expect(
      verifyWsConnection(
        { token, expectedRoomId: otherRoom, connectionId: 'sock-1' },
        { jwtSecret: SECRET, idempotency },
      ),
    ).rejects.toThrow();
  });

  it('rejects an expired token', async () => {
    const token = await signEmbedToken(
      {
        sub: 'user-1',
        projectId: PROJECT_ID,
        roomId: ROOM_ID,
        role: 'viewer',
        aud: `room:${ROOM_ID}`,
      },
      { secret: SECRET, ttl: -1, audience: `room:${ROOM_ID}` },
    );
    await expect(
      verifyWsConnection(
        { token, expectedRoomId: ROOM_ID, connectionId: 'sock-1' },
        { jwtSecret: SECRET, idempotency },
      ),
    ).rejects.toThrow(/invalid_token/);
  });

  it('rejects a non-embed token class', async () => {
    const token = await signSessionToken(
      { sub: 'user-1', workspaceId: 'ws-1' },
      { secret: SECRET, ttl: 60, audience: `room:${ROOM_ID}` },
    );
    await expect(
      verifyWsConnection(
        { token, expectedRoomId: ROOM_ID, connectionId: 'sock-1' },
        { jwtSecret: SECRET, idempotency },
      ),
    ).rejects.toThrow(/wrong_token_class/);
  });
});
