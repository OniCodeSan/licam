/**
 * useMedia — wire a LiveKit Room to the AuroraRoom event surface.
 *
 * This hook is opt-in: import it (and `livekit-client`) only if your app
 * needs media. The MediaAdapter forwards every interesting LiveKit event
 * onto the AuroraRoom's typed emitter, so consumers can subscribe via
 * the same `room.on('media:connected', …)` API everywhere.
 *
 * Usage:
 *
 *   import { Room } from 'livekit-client';
 *   import { useMedia } from '@aurora/sdk-react';
 *
 *   function MyRoom() {
 *     const lkRoom = useRef(new Room()).current;
 *     useMedia(lkRoom, { livekitUrl, livekitToken });
 *     …
 *   }
 */
import { MediaAdapter } from '@aurora/sdk-js/media';
import type { Room as LiveKitRoom } from 'livekit-client';
import { useEffect } from 'react';
import { useAuroraRoomInstance } from './room-context.js';

export interface UseMediaOptions {
  livekitUrl: string;
  livekitToken: string;
  /** Forward `participant:speaking` events from LiveKit. Default true. */
  forwardSpeaking?: boolean;
}

export function useMedia(lkRoom: LiveKitRoom, opts: UseMediaOptions): void {
  const auroraRoom = useAuroraRoomInstance();
  const { livekitUrl, livekitToken, forwardSpeaking } = opts;

  useEffect(() => {
    if (typeof window === 'undefined') return; // SSR guard
    const media = new MediaAdapter(auroraRoom, lkRoom, { forwardSpeaking });
    void media.connect(livekitUrl, livekitToken);
    return () => media.disconnect();
  }, [auroraRoom, lkRoom, livekitUrl, livekitToken, forwardSpeaking]);
}
