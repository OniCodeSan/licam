/**
 * Read-only access to the current AuroraRoom + its connection state.
 *
 * Designed for minimal rerenders: state changes flow through useSyncExternalStore
 * so React only schedules a render when the state value actually changes.
 */
import type { AuroraRoom, ConnectionState } from '@aurora/sdk-js';
import { useSyncExternalStore } from 'react';
import { useAuroraRoomInstance } from './room-context.js';

export interface UseRoomResult {
  room: AuroraRoom;
  state: ConnectionState;
}

export function useRoom(): UseRoomResult {
  const room = useAuroraRoomInstance();
  const state = useSyncExternalStore<ConnectionState>(
    (cb) => room.on('state:changed', cb),
    () => room.state,
    () => 'idle', // SSR snapshot
  );
  return { room, state };
}
