/**
 * Per-room context: holds the current AuroraRoom instance for descendant
 * hooks. RealtimeRoom is the only thing that creates/destroys this.
 */
import type { AuroraRoom } from '@aurora/sdk-js';
import { createContext, useContext } from 'react';

export const AuroraRoomContext = createContext<AuroraRoom | null>(null);

export function useAuroraRoomInstance(): AuroraRoom {
  const room = useContext(AuroraRoomContext);
  if (!room) {
    throw new Error('aurora: hook must be used inside <RealtimeRoom> (or pass a room directly).');
  }
  return room;
}
