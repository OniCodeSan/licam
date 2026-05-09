/**
 * <AuroraProvider> — supplies the API base + token provider to descendant
 * RealtimeRoom / hook calls. Provider is intentionally small: it doesn't
 * own any room state. State is per-room, owned by RealtimeRoom.
 */
import type { TokenProvider } from '@aurora/sdk-js';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

export interface AuroraProviderConfig {
  apiBase: string;
  tokenProvider: TokenProvider;
  /** Override per-room defaults. */
  defaults?: {
    refreshLeadMs?: number;
    heartbeatMs?: number;
    debug?: boolean;
  };
}

const Ctx = createContext<AuroraProviderConfig | null>(null);

export interface AuroraProviderProps extends AuroraProviderConfig {
  children: ReactNode;
}

export function AuroraProvider({ children, ...config }: AuroraProviderProps) {
  // memoise so provider identity stays stable when only `children` changes.
  const value = useMemo(
    () => ({
      apiBase: config.apiBase,
      tokenProvider: config.tokenProvider,
      defaults: config.defaults,
    }),
    [config.apiBase, config.tokenProvider, config.defaults],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuroraConfig(): AuroraProviderConfig {
  const ctx = useContext(Ctx);
  if (!ctx) {
    throw new Error('aurora: useAuroraConfig must be used inside <AuroraProvider>');
  }
  return ctx;
}
