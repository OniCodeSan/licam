/**
 * useModeration — moderator-side controls.
 *
 * The hook returns four async actions. They all reach the server via the
 * AuroraRoom's typed mod-command path. Server-side enforcement: only
 * `host` / `co_host` / `moderator` can succeed.
 */
import { useCallback, useMemo } from 'react';
import { useAuroraRoomInstance } from './room-context.js';

export interface UseModerationResult {
  mute: (targetIdentity: string, reason?: string) => Promise<void>;
  hideMessage: (messageId: string, reason?: string) => Promise<void>;
  kick: (targetIdentity: string, reason?: string) => Promise<{ kicked: number }>;
}

export function useModeration(): UseModerationResult {
  const room = useAuroraRoomInstance();

  const mute = useCallback(
    (targetIdentity: string, reason?: string) => room.mute(targetIdentity, { reason }),
    [room],
  );
  const hideMessage = useCallback(
    (messageId: string, reason?: string) => room.hideMessage(messageId, { reason }),
    [room],
  );
  const kick = useCallback(
    (targetIdentity: string, reason?: string) => room.kick(targetIdentity, { reason }),
    [room],
  );

  return useMemo(() => ({ mute, hideMessage, kick }), [mute, hideMessage, kick]);
}
