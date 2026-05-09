import { describe, expect, it } from 'vitest';
import { stableUuid } from './reaper.js';

describe('stableUuid', () => {
  it('produces a UUID-shaped string', () => {
    const id = stableUuid(['viewer-left', 'session-1', 'conn-1', 'reaper']);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('is deterministic — same inputs give the same id', () => {
    const a = stableUuid(['viewer-left', 'session-1', 'conn-1', 'reaper']);
    const b = stableUuid(['viewer-left', 'session-1', 'conn-1', 'reaper']);
    expect(a).toBe(b);
  });

  it('different inputs give different ids', () => {
    const a = stableUuid(['viewer-left', 'session-1', 'conn-1', 'reaper']);
    const b = stableUuid(['viewer-left', 'session-1', 'conn-2', 'reaper']);
    expect(a).not.toBe(b);
  });

  it('order matters — same parts in different order produce different ids', () => {
    const a = stableUuid(['a', 'b', 'c']);
    const b = stableUuid(['c', 'b', 'a']);
    expect(a).not.toBe(b);
  });
});
