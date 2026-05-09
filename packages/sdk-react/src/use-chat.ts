/**
 * useChat — receive chat messages + send new ones.
 *
 * Returns a stable list of visible messages plus a `send()` function. The
 * underlying `AuroraRoom.sendChat` is idempotent + reconnect-safe; calling
 * `send()` while disconnected queues the message until the next connect.
 *
 * Snapshot reconciliation:
 *   On connect, the server emits `room:snapshot` with the recent N messages.
 *   This hook seeds `messages` from the snapshot and de-dupes against
 *   subsequent `chat:new` events by messageId.
 */
import type { AuroraEventMap, ChatSendOptions, ChatSendResult } from '@aurora/sdk-js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuroraRoomInstance } from './room-context.js';

export type ChatMessage = AuroraEventMap['chat:new'];

export interface UseChatOptions {
  /** Limit on how many messages to keep in memory. Default 200. */
  maxMessages?: number;
  /** Show optimistic local emissions (default true). */
  showOptimistic?: boolean;
}

export interface UseChatResult {
  messages: ChatMessage[];
  /** Send a chat message. Returns the canonical server result. */
  send: (body: string, options?: ChatSendOptions) => Promise<ChatSendResult>;
}

export function useChat(opts: UseChatOptions = {}): UseChatResult {
  const room = useAuroraRoomInstance();
  const max = opts.maxMessages ?? 200;
  const showOptimistic = opts.showOptimistic ?? true;
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    const offSnapshot = room.on('room:snapshot', ({ recentMessages }) => {
      setMessages(
        recentMessages.map((m) => ({
          messageId: m.messageId,
          identity: m.identity,
          body: m.body,
          metadata: m.metadata,
          createdAt: m.createdAt,
        })),
      );
    });

    const offNew = room.on('chat:new', (m) => {
      if (!showOptimistic && m.optimistic) return;
      setMessages((cur) => {
        if (cur.some((x) => x.messageId === m.messageId)) return cur;
        return [...cur.slice(-max + 1), m];
      });
    });

    const offAck = room.on('chat:ack', ({ clientMessageId, messageId, status }) => {
      if (status === 'rejected' || !messageId) {
        setMessages((cur) => cur.filter((m) => m.clientMessageId !== clientMessageId));
        return;
      }
      setMessages((cur) =>
        cur.map((m) =>
          m.optimistic && m.clientMessageId === clientMessageId
            ? { ...m, messageId, optimistic: false, clientMessageId: undefined }
            : m,
        ),
      );
    });

    const offHidden = room.on('chat:hidden', ({ messageId }) => {
      setMessages((cur) => cur.filter((m) => m.messageId !== messageId));
    });

    const offDisconnected = room.on('disconnected', ({ willReconnect }) => {
      if (!willReconnect) setMessages([]);
    });

    return () => {
      offSnapshot();
      offNew();
      offAck();
      offHidden();
      offDisconnected();
    };
  }, [room, max, showOptimistic]);

  const send = useCallback(
    (body: string, sendOpts?: ChatSendOptions) => {
      const merged: ChatSendOptions = {
        optimistic: sendOpts?.optimistic ?? showOptimistic,
        metadata: sendOpts?.metadata,
        clientMessageId: sendOpts?.clientMessageId,
      };
      return room.sendChat(body, merged);
    },
    [room, showOptimistic],
  );

  return useMemo(() => ({ messages, send }), [messages, send]);
}
