import { describe, expect, it } from 'vitest';
import { mulberry32, pickFrom, randInt } from './seedRandom';

describe('seedRandom', () => {
  it('mulberry32 is deterministic for a given seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const sa = Array.from({ length: 8 }, () => a());
    const sb = Array.from({ length: 8 }, () => b());
    expect(sa).toEqual(sb);
  });

  it('mulberry32 differs across seeds', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const va = Array.from({ length: 5 }, () => a());
    const vb = Array.from({ length: 5 }, () => b());
    expect(va).not.toEqual(vb);
  });

  it('pickFrom returns an element from the array', () => {
    const r = mulberry32(7);
    const items = ['a', 'b', 'c'] as const;
    for (let i = 0; i < 50; i++) {
      expect(items).toContain(pickFrom(r, items));
    }
  });

  it('randInt stays within bounds', () => {
    const r = mulberry32(13);
    for (let i = 0; i < 100; i++) {
      const v = randInt(r, 5, 10);
      expect(v).toBeGreaterThanOrEqual(5);
      expect(v).toBeLessThanOrEqual(10);
    }
  });
});
