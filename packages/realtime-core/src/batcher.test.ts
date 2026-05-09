import { describe, expect, it, vi } from 'vitest';
import { Batcher } from './batcher.js';

describe('Batcher', () => {
  it('flushes when maxItems is reached', async () => {
    const flushed: Array<[string, number[]]> = [];
    const b = new Batcher<number>({
      maxItems: 3,
      maxIntervalMs: 1000,
      flush: (k, items) => {
        flushed.push([k, items]);
      },
    });
    b.add('r1', 1);
    b.add('r1', 2);
    b.add('r1', 3);
    // microtask boundary
    await Promise.resolve();
    expect(flushed).toEqual([['r1', [1, 2, 3]]]);
  });

  it('flushes after maxIntervalMs', async () => {
    vi.useFakeTimers();
    const flushed: Array<[string, number[]]> = [];
    const b = new Batcher<number>({
      maxItems: 100,
      maxIntervalMs: 50,
      flush: (k, items) => {
        flushed.push([k, items]);
      },
    });
    b.add('r1', 1);
    b.add('r1', 2);
    vi.advanceTimersByTime(60);
    await Promise.resolve();
    expect(flushed).toEqual([['r1', [1, 2]]]);
    vi.useRealTimers();
  });

  it('drops oldest above maxQueueSize and reports', () => {
    const drops: Array<[string, number]> = [];
    const b = new Batcher<number>({
      maxItems: 100,
      maxIntervalMs: 1000,
      maxQueueSize: 3,
      flush: () => {},
      onDrop: (k, n) => drops.push([k, n]),
    });
    for (let i = 0; i < 5; i++) b.add('r1', i);
    expect(drops).toEqual([
      ['r1', 1],
      ['r1', 1],
    ]);
  });

  it('flushAll drains every key', async () => {
    const flushed: string[] = [];
    const b = new Batcher<number>({
      maxItems: 100,
      maxIntervalMs: 10_000,
      flush: (k) => {
        flushed.push(k);
      },
    });
    b.add('a', 1);
    b.add('b', 1);
    await b.flushAll();
    expect(flushed.sort()).toEqual(['a', 'b']);
  });
});
