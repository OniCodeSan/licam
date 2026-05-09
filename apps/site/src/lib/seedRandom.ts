/**
 * Deterministic PRNG — Mulberry32. Good enough for non-cryptographic
 * simulation work, fits in 12 lines, and is bit-exact across runs.
 *
 * The simulator uses this to drive the dashboard mock so two visitors
 * loading the page at the same moment see the same flow — that "this is
 * one runtime" feeling.
 */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickFrom<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)] ?? items[0]!;
}

export function randInt(rand: () => number, min: number, max: number): number {
  return Math.floor(rand() * (max - min + 1)) + min;
}
