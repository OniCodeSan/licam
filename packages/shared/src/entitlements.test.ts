import { describe, expect, it } from 'vitest';
import { hasFeature, resolveEntitlements, withinQuota } from './entitlements.js';

describe('entitlements', () => {
  it('returns plan defaults when no overrides', () => {
    const ent = resolveEntitlements({ planKey: 'free', flags: [] });
    expect(ent.plan.key).toBe('free');
    expect(ent.features.chat).toBe(true);
    expect(ent.features.recordings).toBe(false);
    expect(ent.quotas.recordingMinutesPerMonth).toBe(0);
  });

  it('falls back to free for an unknown plan key', () => {
    const ent = resolveEntitlements({ planKey: 'mystery', flags: [] });
    expect(ent.plan.key).toBe('free');
  });

  it('applies a boolean feature override', () => {
    const ent = resolveEntitlements({
      planKey: 'free',
      flags: [{ key: 'recordings', enabled: true, value: null }],
    });
    expect(ent.features.recordings).toBe(true);
  });

  it('applies a numeric feature override via value', () => {
    const ent = resolveEntitlements({
      planKey: 'free',
      flags: [{ key: 'auditLogDays', enabled: true, value: 60 }],
    });
    expect(ent.features.auditLogDays).toBe(60);
  });

  it('applies a quota override', () => {
    const ent = resolveEntitlements({
      planKey: 'free',
      flags: [{ key: 'concurrentViewersPerRoom', enabled: true, value: 200 }],
    });
    expect(ent.quotas.concurrentViewersPerRoom).toBe(200);
  });

  it('treats null override as unlimited', () => {
    const ent = resolveEntitlements({
      planKey: 'free',
      flags: [{ key: 'apiRequestsPerMonth', enabled: true, value: null }],
    });
    expect(ent.quotas.apiRequestsPerMonth).toBeNull();
  });

  it('withinQuota: null = unlimited, else <=', () => {
    expect(withinQuota(99, null)).toBe(true);
    expect(withinQuota(10, 10)).toBe(true);
    expect(withinQuota(11, 10)).toBe(false);
  });

  it('hasFeature reads booleans and positive numbers', () => {
    const ent = resolveEntitlements({ planKey: 'starter', flags: [] });
    expect(hasFeature(ent, 'recordings')).toBe(true);
    expect(hasFeature(ent, 'customBranding')).toBe(false);
    expect(hasFeature(ent, 'auditLogDays')).toBe(true);
  });
});
