/**
 * <RealtimeRoom roomId={…}>
 *   {(state) => <YourUI state={state} />}
 * </RealtimeRoom>
 *
 * Owns the AuroraRoom instance for its subtree:
 *   - Creates the room on mount.
 *   - Connects (unless `autoConnect={false}`).
 *   - Tears it down on unmount.
 *   - SSR-safe: never connects on the server (no `window`).
 *
 * Children can be:
 *   - render-prop: gets the latest connection state.
 *   - normal nodes: just render alongside the wired room.
 */
import { AuroraRoom, type ConnectionState } from '@aurora/sdk-js';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuroraConfig } from './provider.js';
import { AuroraRoomContext } from './room-context.js';

export interface RealtimeRoomProps {
  roomId: string;
  /** Skip the auto-connect on mount. */
  autoConnect?: boolean;
  /** Local override for AuroraProvider defaults. */
  options?: {
    debug?: boolean;
    heartbeatMs?: number;
    refreshLeadMs?: number;
    autoReconnect?: boolean;
  };
  children?: ReactNode | ((state: ConnectionState) => ReactNode);
}

export function RealtimeRoom({ roomId, autoConnect = true, options, children }: RealtimeRoomProps) {
  const config = useAuroraConfig();
  const [state, setState] = useState<ConnectionState>('idle');
  const roomRef = useRef<AuroraRoom | null>(null);

  // Build / tear down the room as `roomId` or transport config change.
  useEffect(() => {
    if (typeof window === 'undefined') return; // SSR guard
    const room = new AuroraRoom({
      roomId,
      apiBase: config.apiBase,
      tokenProvider: config.tokenProvider,
      heartbeatMs: options?.heartbeatMs ?? config.defaults?.heartbeatMs,
      refreshLeadMs: options?.refreshLeadMs ?? config.defaults?.refreshLeadMs,
      debug: options?.debug ?? config.defaults?.debug,
      autoReconnect: options?.autoReconnect,
    });
    roomRef.current = room;

    const off = room.on('state:changed', ({ state: s }) => setState(s));
    if (autoConnect) {
      void room.connect();
    }
    return () => {
      off();
      room.destroy();
      roomRef.current = null;
      setState('idle');
    };
    // Intentionally pinned to identity-relevant inputs. `options.*`
    // changes do NOT tear down the room — caller can call new APIs
    // imperatively via `useRoom().room` if they need to retune.
  }, [roomId, config.apiBase, config.tokenProvider, autoConnect]);

  return (
    <AuroraRoomContext.Provider value={roomRef.current}>
      {typeof children === 'function' ? children(state) : children}
    </AuroraRoomContext.Provider>
  );
}
