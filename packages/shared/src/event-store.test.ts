import { describe, expect, it } from 'vitest';
import { InMemoryEventStore } from './event-store.js';
import { buildEvent } from './events.js';

const projectId = '00000000-0000-0000-0000-000000000001';

describe('InMemoryEventStore', () => {
  it('persists once and reports duplicates', async () => {
    const store = new InMemoryEventStore();
    const ev = buildEvent({
      type: 'reaction.sent',
      version: 1,
      projectId,
      payload: { identity: 'u', kind: 'fire' },
    });
    expect(await store.persist(ev)).toBe(true);
    expect(await store.persist(ev)).toBe(false);
    expect(store.size()).toBe(1);
  });

  it('keeps every distinct event', async () => {
    const store = new InMemoryEventStore();
    for (let i = 0; i < 5; i++) {
      await store.persist(
        buildEvent({
          type: 'reaction.sent',
          version: 1,
          projectId,
          payload: { identity: `u${i}`, kind: 'fire' },
        }),
      );
    }
    expect(store.list()).toHaveLength(5);
  });
});
