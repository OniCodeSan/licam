/**
 * usePresence — list of currently-known participants in this room.
 *
 * Phase 2 implementation:
 *   - Tracks `participant:joined` / `participant:left` events the SDK emits.
 *   - First-time join doesn't include "who was already here" — that's the
 *     `room:state` payload landing in Phase 3 (then this hook seeds from it).
 */
import { useEffect, useState } from 'react';
import type { ParticipantRole } from '@aurora/sdk-js';
import { useAuroraRoomInstance } from './room-context.js';

export interface PresenceParticipant {
  identity: string;
  role: ParticipantRole;
  joinedAtMs: number;
}

export function usePresence(): PresenceParticipant[] {
  const room = useAuroraRoomInstance();
  const [participants, setParticipants] = useState<PresenceParticipant[]>([]);

  useEffect(() => {
    const offJoin = room.on('participant:joined', ({ identity, role }) => {
      setParticipants((cur) => {
        if (cur.some((p) => p.identity === identity)) return cur;
        return [...cur, { identity, role, joinedAtMs: Date.now() }];
      });
    });
    const offLeave = room.on('participant:left', ({ identity }) => {
      setParticipants((cur) => cur.filter((p) => p.identity !== identity));
    });
    const offDisconnected = room.on('disconnected', () => {
      // Server-side state is authoritative on reconnect; clear local view.
      setParticipants([]);
    });
    return () => {
      offJoin();
      offLeave();
      offDisconnected();
    };
  }, [room]);

  return participants;
}
