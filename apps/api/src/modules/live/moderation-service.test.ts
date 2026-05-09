import { describe, expect, it } from 'vitest';
import { assertModeratorRole } from './moderation-service.js';

describe('assertModeratorRole', () => {
  it('accepts host / co_host / moderator', () => {
    expect(() => assertModeratorRole('host')).not.toThrow();
    expect(() => assertModeratorRole('co_host')).not.toThrow();
    expect(() => assertModeratorRole('moderator')).not.toThrow();
  });

  it('rejects viewer + unknown roles', () => {
    expect(() => assertModeratorRole('viewer')).toThrow(/moderator_role_required/);
    expect(() => assertModeratorRole('superuser')).toThrow(/moderator_role_required/);
    expect(() => assertModeratorRole('')).toThrow(/moderator_role_required/);
  });
});
