export { AuroraProvider, useAuroraConfig } from './provider.js';
export type { AuroraProviderConfig, AuroraProviderProps } from './provider.js';
export { RealtimeRoom } from './realtime-room.js';
export type { RealtimeRoomProps } from './realtime-room.js';
export { useRoom } from './use-room.js';
export type { UseRoomResult } from './use-room.js';
export { usePresence } from './use-presence.js';
export type { PresenceParticipant } from './use-presence.js';
export { useChat } from './use-chat.js';
export type { ChatMessage, UseChatOptions } from './use-chat.js';
export { useReactions } from './use-reactions.js';
export type { ReactionCounts } from './use-reactions.js';
// Re-export the underlying room context for advanced consumers (e.g. tests).
export { AuroraRoomContext, useAuroraRoomInstance } from './room-context.js';
