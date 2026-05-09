/**
 * useReactions — running counts of reaction kinds + a `send` function.
 *
 * `send` is fire-and-forget. The server batches reactions per-room and
 * broadcasts a coalesced `reaction:burst` to every connection.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuroraRoomInstance } from './room-context.js';

export type ReactionCounts = Record<string, number>;

export interface UseReactionsResult {
  counts: ReactionCounts;
  send: (kind: string) => void;
}

export function useReactions(): UseReactionsResult {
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

  const send = useCallback((kind: string) => room.sendReaction(kind), [room]);

  return useMemo(() => ({ counts, send }), [counts, send]);
}
