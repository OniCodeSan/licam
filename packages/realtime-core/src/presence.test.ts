import { beforeEach, describe, expect, it } from 'vitest';
import { PresenceRegistry, type PresenceRedis } from './presence.js';

/** Minimal in-memory PresenceRedis fake — just enough for the registry's calls. */
class FakeRedis implements PresenceRedis {
  private readonly sets = new Map<string, Map<string, number>>();

  async zadd(key: string, score: number, member: string) {
    const m = this.sets.get(key) ?? new Map();
    m.set(member, score);
    this.sets.set(key, m);
  }
  async zrem(key: string, ...members: string[]) {
    const m = this.sets.get(key);
    if (m) for (const x of members) m.delete(x);
  }
  async zrange(key: string) {
    return [...(this.sets.get(key)?.keys() ?? [])];
  }
  async zrangebyscore(key: string, min: number | string, max: number | string) {
    const m = this.sets.get(key);
    if (!m) return [];
    const lo = min === '-inf' ? -Infinity : Number(min);
    const hi = max === '+inf' ? Infinity : Number(max);
    return [...m.entries()].filter(([, s]) => s >= lo && s <= hi).map(([k]) => k);
  }
  async zremrangebyscore(key: string, min: number | string, max: number | string) {
    const m = this.sets.get(key);
    if (!m) return;
    const lo = min === '-inf' ? -Infinity : Number(min);
    const hi = max === '+inf' ? Infinity : Number(max);
    for (const [k, s] of [...m.entries()]) if (s >= lo && s <= hi) m.delete(k);
  }
  async zcard(key: string) {
    return this.sets.get(key)?.size ?? 0;
  }
  async expire() {
    /* no-op */
  }
}

describe('PresenceRegistry', () => {
  let redis: FakeRedis;
  let presence: PresenceRegistry;

  beforeEach(() => {
    redis = new FakeRedis();
    presence = new PresenceRegistry(redis, { ttlSeconds: 30 });
  });

  it('registers a heartbeat and lists alive connections', async () => {
    await presence.heartbeat('room-1', 'conn-A', 1000);
    await presence.heartbeat('room-1', 'conn-B', 1100);
    const alive = await presence.listAlive('room-1', 1200);
    expect(alive.sort()).toEqual(['conn-A', 'conn-B']);
    expect(await presence.count('room-1')).toBe(2);
  });

  it('explicit leave removes the connection', async () => {
    await presence.heartbeat('room-1', 'conn-A', 1000);
    await presence.leave('room-1', 'conn-A');
    expect(await presence.count('room-1')).toBe(0);
  });

  it('sweep evicts stale entries and returns them', async () => {
    await presence.heartbeat('room-1', 'old', 0);
    await presence.heartbeat('room-1', 'fresh', 60_000);
    const evicted = await presence.sweep('room-1', 60_000); // ttl=30s, cutoff=30_000
    expect(evicted).toEqual(['old']);
    expect(await presence.listAlive('room-1', 60_000)).toEqual(['fresh']);
  });
});
