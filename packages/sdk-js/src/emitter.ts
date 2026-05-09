/**
 * Tiny strongly-typed event emitter.
 *
 * Avoids `eventemitter3` (≈ 1KB) so we don't add a dep just for this.
 * Keeps the surface minimal: on / off / emit / once / subscribe.
 */
import type { AuroraEventMap, AuroraEventName, Listener } from './types.js';

type ListenerSet<E extends AuroraEventName> = Set<Listener<E>>;

export class TypedEmitter {
  private readonly listeners = new Map<AuroraEventName, ListenerSet<AuroraEventName>>();

  on<E extends AuroraEventName>(event: E, listener: Listener<E>): () => void {
    let set = this.listeners.get(event) as ListenerSet<E> | undefined;
    if (!set) {
      set = new Set<Listener<E>>();
      this.listeners.set(event, set as ListenerSet<AuroraEventName>);
    }
    set.add(listener);
    return () => this.off(event, listener);
  }

  once<E extends AuroraEventName>(event: E, listener: Listener<E>): () => void {
    const wrapped: Listener<E> = (payload) => {
      this.off(event, wrapped);
      listener(payload);
    };
    return this.on(event, wrapped);
  }

  off<E extends AuroraEventName>(event: E, listener: Listener<E>): void {
    const set = this.listeners.get(event) as ListenerSet<E> | undefined;
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) this.listeners.delete(event);
  }

  emit<E extends AuroraEventName>(event: E, payload: AuroraEventMap[E]): void {
    const set = this.listeners.get(event) as ListenerSet<E> | undefined;
    if (!set) return;
    // Snapshot so unsubscribe-during-emit doesn't skip listeners.
    for (const listener of [...set]) {
      try {
        listener(payload);
      } catch (err) {
        // Don't let one rogue listener kill the rest.
        console.error('[aurora] listener threw', err);
      }
    }
  }

  removeAll(): void {
    this.listeners.clear();
  }
}
