import { describe, expect, it } from 'vitest';
import { InMemoryIdempotencyStore, deduplicateEvent, deduplicateRequest } from './idempotency.js';

describe('idempotency', () => {
  it('acquires a key once and rejects duplicates', async () => {
    const store = new InMemoryIdempotencyStore();
    expect(await store.acquire('k', 60)).toBe(true);
    expect(await store.acquire('k', 60)).toBe(false);
  });

  it('re-acquires after TTL expiry', async () => {
    const store = new InMemoryIdempotencyStore();
    expect(await store.acquire('k', -1)).toBe(true);
    expect(await store.acquire('k', 60)).toBe(true);
  });

  it('deduplicateEvent uses the eventId', async () => {
    const store = new InMemoryIdempotencyStore();
    const ev = { eventId: 'abc' };
    expect(await deduplicateEvent(store, ev)).toBe(true);
    expect(await deduplicateEvent(store, ev)).toBe(false);
  });

  it('deduplicateRequest namespaces by scope', async () => {
    const store = new InMemoryIdempotencyStore();
    expect(await deduplicateRequest(store, 'rooms.create', 'k1')).toBe(true);
    expect(await deduplicateRequest(store, 'rooms.create', 'k1')).toBe(false);
    expect(await deduplicateRequest(store, 'rooms.update', 'k1')).toBe(true);
  });
});
