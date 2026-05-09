/**
 * Debug surface.
 *
 * `new AuroraRoom({ debug: true })` flips this on. Operators can also
 * toggle it at runtime via:
 *
 *   window.__AURORA_DEBUG__ = true;   // verbose
 *   window.__AURORA_DEBUG__ = false;  // quiet
 *
 * The flag is checked on every log call so operators can flip it from
 * devtools without restarting the page.
 */
declare global {
  interface Window {
    __AURORA_DEBUG__?: boolean;
    /** Snapshot of every active SDK instance, exposed for diagnostics. */
    __AURORA_INSTANCES__?: Record<string, unknown>;
  }
}

export interface DebugLogger {
  enabled(): boolean;
  log(scope: string, msg: string, data?: unknown): void;
}

let constructorDebug = false;
export function setConstructorDebug(on: boolean): void {
  constructorDebug = on;
}

export const debug: DebugLogger = {
  enabled() {
    if (constructorDebug) return true;
    if (typeof window !== 'undefined' && window.__AURORA_DEBUG__) return true;
    return false;
  },
  log(scope, msg, data) {
    if (!debug.enabled()) return;
    const ts = new Date().toISOString().slice(11, 23);
    if (data !== undefined) {
      console.debug(`[aurora ${ts}] ${scope}: ${msg}`, data);
    } else {
      console.debug(`[aurora ${ts}] ${scope}: ${msg}`);
    }
  },
};

/**
 * Register an instance under a stable id so devtools can poke at it:
 *
 *   window.__AURORA_INSTANCES__['room:<id>'].state
 */
export function registerInstance(id: string, instance: unknown): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__AURORA_INSTANCES__ ??= {};
  window.__AURORA_INSTANCES__[id] = instance;
  return () => {
    if (window.__AURORA_INSTANCES__) {
      delete window.__AURORA_INSTANCES__[id];
    }
  };
}
