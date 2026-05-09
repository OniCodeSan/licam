import { describe, expect, it, vi } from 'vitest';
import { runUsageAggregatorOnce } from './usage-aggregator.js';

describe('runUsageAggregatorOnce', () => {
  it('drains keys in batches and decrements counters', async () => {
    const ws = '11111111-1111-1111-1111-111111111111';
    const today = new Date().toISOString().slice(0, 10);
    const key = `aurora:usage:counter:${ws}:api_request:${today}`;

    let scanCallCount = 0;
    const redis = {
      scan: vi.fn(async () => {
        scanCallCount += 1;
        if (scanCallCount === 1) return ['0', [key]] as [string, string[]];
        return ['0', []] as [string, string[]];
      }),
      get: vi.fn(async () => '17'),
      decrby: vi.fn(async () => 0),
    };

    const executes: Array<unknown> = [];
    const db = { execute: vi.fn(async (q: unknown) => executes.push(q)) } as unknown as never;
    const log = { info: vi.fn(), warn: vi.fn(), child: () => log } as unknown as never;

    const result = await runUsageAggregatorOnce({ db, redis, logger: log });
    expect(result.keysScanned).toBe(1);
    expect(result.bucketsUpserted).toBe(1);
    expect(redis.decrby).toHaveBeenCalledWith(key, 17);
    expect(executes.length).toBe(1);
  });

  it('skips malformed keys', async () => {
    const redis = {
      scan: vi.fn(async () => ['0', ['aurora:usage:counter:bad-key']] as [string, string[]]),
      get: vi.fn(async () => '5'),
      decrby: vi.fn(),
    };
    const db = { execute: vi.fn() } as unknown as never;
    const log = { info: vi.fn(), warn: vi.fn(), child: () => log } as unknown as never;
    const r = await runUsageAggregatorOnce({ db, redis, logger: log });
    expect(r.bucketsUpserted).toBe(0);
    expect(redis.decrby).not.toHaveBeenCalled();
  });
});
