/**
 * useChat — receive chat messages for the current room.
 *
 * Phase 2 ships this as a passive subscriber: messages received via
 * `chat:new` events are appended to the in-memory list, and `chat:hidden`
 * removes them. The gateway doesn't emit chat events yet — Phase 3 wires
 * the inbound `chat:send` path and the broadcast that this hook listens
 * for. Until then, the hook is a no-op for production rooms but provides
 * a stable typed surface to integrate against.
 */
import { useEffect, useState } from 'react';
import type { AuroraEventMap } from '@aurora/sdk-js';
import { useAuroraRoomInstance } from './room-context.js';

export type ChatMessage = AuroraEventMap['chat:new'];

export interface UseChatOptions {
  /** Limit on how many messages to keep in memory. Default 200. */
  maxMessages?: number;
}

export function useChat(opts: UseChatOptions = {}): ChatMessage[] {
  const room = useAuroraRoomInstance();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const max = opts.maxMessages ?? 200;

  useEffect(() => {
    const offNew = room.on('chat:new', (m) => {
      setMessages((cur) => [...cur.slice(-max + 1), m]);
    });
    const offHidden = room.on('chat:hidden', ({ messageId }) => {
      setMessages((cur) => cur.filter((m) => m.messageId !== messageId));
    });
    const offDisconnected = room.on('disconnected', ({ willReconnect }) => {
      // Don't drop history during a reconnect — the user may want it back.
      if (!willReconnect) setMessages([]);
    });
    return () => {
      offNew();
      offHidden();
      offDisconnected();
    };
  }, [room, max]);

  return messages;
}
