#!/usr/bin/env tsx
/**
 * Seed a demo workspace + project + API key + room and print a join URL
 * suitable for the viewer test page or an iframe embed.
 *
 * Idempotent on the email/slug: if the workspace already exists, we log in
 * instead of registering. State is written to `.demo.json` so the script
 * can be rerun to refresh tokens.
 *
 * Usage:
 *   pnpm seed:demo
 *   pnpm seed:demo --api-base=http://localhost:3000 --identity=alice
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';

interface Cli {
  apiBase: string;
  email: string;
  password: string;
  workspaceSlug: string;
  workspaceName: string;
  projectName: string;
  identity: string;
  role: 'host' | 'co_host' | 'viewer' | 'moderator';
  out: string;
}

interface DemoState {
  apiBase: string;
  workspaceId: string;
  workspaceSlug: string;
  userEmail: string;
  sessionToken: string;
  projectId: string;
  apiKey: string;
  apiKeyPrefix: string;
  roomId: string;
}

function parseCli(): Cli {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    strict: false,
    options: {
      'api-base': { type: 'string' },
      email: { type: 'string' },
      password: { type: 'string' },
      'workspace-slug': { type: 'string' },
      'workspace-name': { type: 'string' },
      'project-name': { type: 'string' },
      identity: { type: 'string' },
      role: { type: 'string' },
      out: { type: 'string' },
    },
  });
  return {
    apiBase: (values['api-base'] as string) ?? 'http://localhost:3000',
    email: (values.email as string) ?? 'demo@aurora.local',
    password: (values.password as string) ?? 'aurora-demo-12chars',
    workspaceSlug: (values['workspace-slug'] as string) ?? 'demo',
    workspaceName: (values['workspace-name'] as string) ?? 'Demo Workspace',
    projectName: (values['project-name'] as string) ?? 'demo',
    identity: (values.identity as string) ?? 'alice',
    role: ((values.role as Cli['role']) ?? 'host') as Cli['role'],
    out: (values.out as string) ?? '.demo.json',
  };
}

async function tryRegister(cli: Cli) {
  const r = await fetch(`${cli.apiBase}/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: cli.email,
      password: cli.password,
      workspaceSlug: cli.workspaceSlug,
      workspaceName: cli.workspaceName,
    }),
  });
  if (r.ok)
    return (await r.json()) as { token: string; user: { id: string }; workspace: { id: string } };
  const body = (await r.json().catch(() => ({}))) as { error?: string };
  if (r.status === 409 && (body.error === 'email_taken' || body.error === 'workspace_slug_taken')) {
    return null;
  }
  throw new Error(`register failed: ${r.status} ${JSON.stringify(body)}`);
}

async function login(cli: Cli) {
  const r = await fetch(`${cli.apiBase}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cli.email, password: cli.password }),
  });
  if (!r.ok) throw new Error(`login failed: ${r.status} ${await r.text()}`);
  return (await r.json()) as { token: string; user: { id: string }; workspace: { id: string } };
}

async function findOrCreateProject(cli: Cli, sessionToken: string): Promise<string> {
  const list = await fetch(`${cli.apiBase}/v1/projects`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  if (list.ok) {
    const rows = (await list.json()) as Array<{ id: string; name: string }>;
    const match = rows.find((p) => p.name === cli.projectName);
    if (match) return match.id;
  }
  const r = await fetch(`${cli.apiBase}/v1/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ name: cli.projectName }),
  });
  if (!r.ok) throw new Error(`create project: ${r.status} ${await r.text()}`);
  const created = (await r.json()) as { id: string };
  return created.id;
}

async function issueApiKey(
  cli: Cli,
  sessionToken: string,
  projectId: string,
): Promise<{ raw: string; prefix: string }> {
  const r = await fetch(`${cli.apiBase}/v1/projects/${projectId}/api-keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ scopes: ['rooms:write', 'rooms:read', 'live:write'] }),
  });
  if (!r.ok) throw new Error(`create api-key: ${r.status} ${await r.text()}`);
  const k = (await r.json()) as { raw: string; prefix: string };
  return k;
}

async function createRoom(cli: Cli, apiKey: string): Promise<string> {
  const r = await fetch(`${cli.apiBase}/v1/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ visibility: 'public' }),
  });
  if (!r.ok) throw new Error(`create room: ${r.status} ${await r.text()}`);
  const room = (await r.json()) as { id: string };
  return room.id;
}

interface JoinTokenPayload {
  embedToken: string;
  livekitUrl: string;
  livekitToken: string;
  livekitRoom: string;
  roomId: string;
  sessionId: string;
  identity: string;
  role: string;
  embedExpiresIn: number;
}

async function mintJoinToken(cli: Cli, apiKey: string, roomId: string): Promise<JoinTokenPayload> {
  const r = await fetch(`${cli.apiBase}/v1/rooms/${roomId}/join-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ identity: cli.identity, role: cli.role, ttlSeconds: 300 }),
  });
  if (!r.ok) throw new Error(`mint join-token: ${r.status} ${await r.text()}`);
  return (await r.json()) as JoinTokenPayload;
}

async function main() {
  const cli = parseCli();
  console.log(`[seed] apiBase=${cli.apiBase} workspace=${cli.workspaceSlug}`);

  // Reuse existing state if available — keeps the API key stable across runs.
  const stateFile = resolve(process.cwd(), cli.out);
  let state: DemoState | null = null;
  try {
    state = JSON.parse(readFileSync(stateFile, 'utf8')) as DemoState;
  } catch {
    /* first run — fine */
  }

  let sessionToken = state?.sessionToken ?? '';
  let workspaceId = state?.workspaceId ?? '';
  let userEmail = state?.userEmail ?? '';

  if (!sessionToken) {
    const registered = await tryRegister(cli);
    const session = registered ?? (await login(cli));
    sessionToken = session.token;
    workspaceId = session.workspace.id;
    userEmail = cli.email;
  } else {
    // Re-login to refresh the session token.
    const session = await login(cli);
    sessionToken = session.token;
    workspaceId = session.workspace.id;
    userEmail = cli.email;
  }

  const projectId = state?.projectId ?? (await findOrCreateProject(cli, sessionToken));
  let apiKey = state?.apiKey ?? '';
  let apiKeyPrefix = state?.apiKeyPrefix ?? '';
  if (!apiKey) {
    const issued = await issueApiKey(cli, sessionToken, projectId);
    apiKey = issued.raw;
    apiKeyPrefix = issued.prefix;
  }
  const roomId = state?.roomId ?? (await createRoom(cli, apiKey));

  // Always mint a fresh join token — it's the operator's whole point in re-running this.
  const joinToken = await mintJoinToken(cli, apiKey, roomId);

  const next: DemoState = {
    apiBase: cli.apiBase,
    workspaceId,
    workspaceSlug: cli.workspaceSlug,
    userEmail,
    sessionToken,
    projectId,
    apiKey,
    apiKeyPrefix,
    roomId,
  };
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(next, null, 2) + '\n');

  const url = new URL(`${cli.apiBase.replace('3000', '5174')}/`);
  url.searchParams.set('apiBase', cli.apiBase);
  url.searchParams.set('roomId', joinToken.roomId);
  url.searchParams.set('embedToken', joinToken.embedToken);
  url.searchParams.set('livekitUrl', joinToken.livekitUrl);
  url.searchParams.set('livekitToken', joinToken.livekitToken);

  const embedUrl = new URL(`${cli.apiBase.replace('3000', '5175')}/`);
  embedUrl.searchParams.set('apiBase', cli.apiBase);
  embedUrl.searchParams.set('roomId', joinToken.roomId);
  embedUrl.searchParams.set('embedToken', joinToken.embedToken);
  embedUrl.searchParams.set('expiresAtMs', String(Date.now() + joinToken.embedExpiresIn * 1000));

  console.log('\n=== demo seed complete ===');
  console.log(`workspace      : ${cli.workspaceSlug}  (${workspaceId})`);
  console.log(`project        : ${projectId}`);
  console.log(`api key        : ${apiKey}`);
  console.log(`room           : ${roomId}`);
  console.log(`viewer test URL: ${url.toString()}`);
  console.log(`embed test URL : ${embedUrl.toString()}`);
  console.log(`state cached at: ${stateFile}`);
}

main().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});
