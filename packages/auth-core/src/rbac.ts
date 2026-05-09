/**
 * Workspace role + scope model.
 * Roles apply to dashboard users; scopes apply to API keys.
 */

export const WORKSPACE_ROLES = ['owner', 'admin', 'developer', 'viewer'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 0,
  developer: 1,
  admin: 2,
  owner: 3,
};

export function roleAtLeast(actual: WorkspaceRole, required: WorkspaceRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

/**
 * API key scopes — keep flat and explicit, like Stripe.
 * `*` is reserved for the workspace-owner-issued root key.
 */
export const API_SCOPES = [
  '*',
  'rooms:read',
  'rooms:write',
  'live:read',
  'live:write',
  'chat:read',
  'chat:write',
  'recordings:read',
  'recordings:write',
  'analytics:read',
  'webhooks:read',
  'webhooks:write',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export function hasScope(granted: readonly string[], required: ApiScope): boolean {
  return granted.includes('*') || granted.includes(required);
}
