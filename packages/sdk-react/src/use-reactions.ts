/**
 * useReactions — running counts of reaction kinds for the current room.
 *
 * Phase 2 ships the wire-up; the gateway emits `reaction:burst` starting
 * Phase 3. The hook returns a stable `Record<kind, count>` object that
 * accumulates over the room's lifetime.
 */
import { useEffect, useState } from 'react';
import { useAuroraRoomInstance } from './room-context.js';

export type ReactionCounts = Record<string, number>;

export function useReactions(): ReactionCounts {
  const room = useAuroraRoomInstance();
  const [counts, setCounts] = useState<ReactionCounts>({});

  useEffect(() => {
    const offBurst = room.on('reaction:burst', ({ counts: delta }) => {
      setCounts((cur) => {
        const next = { ...cur };
        for (const [kind, n] of Object.entries(delta)) {
          next[kind] = (next[kind] ?? 0) + n;
        }
        return next;
      });
    });
    const offDisconnected = room.on('disconnected', ({ willReconnect }) => {
      if (!willReconnect) setCounts({});
    });
    return () => {
      offBurst();
      offDisconnected();
    };
  }, [room]);

  return counts;
}
