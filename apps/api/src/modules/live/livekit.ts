/**
 * LiveKit token mint helper.
 * Wraps `livekit-server-sdk` so the rest of the codebase deals only in our
 * own typed shapes. The LiveKit room name is deterministic from `roomId`
 * (`aurora-<uuid>`) — no extra state to keep in sync.
 */
import { AccessToken, type VideoGrant } from 'livekit-server-sdk';

export type LiveKitRole = 'host' | 'co_host' | 'viewer' | 'moderator';

export interface MintLiveKitTokenInput {
  apiKey: string;
  apiSecret: string;
  roomId: string;
  identity: string;
  role: LiveKitRole;
  ttlSeconds: number;
}

export interface MintedLiveKitToken {
  token: string;
  livekitRoom: string;
  expiresAtMs: number;
}

export function liveKitRoomName(roomId: string): string {
  return `aurora-${roomId}`;
}

export async function mintLiveKitToken(input: MintLiveKitTokenInput): Promise<MintedLiveKitToken> {
  const livekitRoom = liveKitRoomName(input.roomId);

  const grant: VideoGrant = {
    room: livekitRoom,
    roomJoin: true,
    roomCreate: input.role === 'host' || input.role === 'co_host',
    canSubscribe: true,
    canPublish: input.role !== 'viewer',
    canPublishData: true,
  };

  const at = new AccessToken(input.apiKey, input.apiSecret, {
    identity: input.identity,
    ttl: input.ttlSeconds,
  });
  at.addGrant(grant);

  const token = await at.toJwt();
  return {
    token,
    livekitRoom,
    expiresAtMs: Date.now() + input.ttlSeconds * 1000,
  };
}
