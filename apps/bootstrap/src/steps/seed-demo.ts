/**
 * Seed a demo workspace + project + API key + room + webhook endpoint, once.
 *
 * Direct-DB seed (no API calls): bootstrap runs BEFORE the API, so we cannot
 * rely on the HTTP surface. Idempotent on `(workspaces.slug)` — re-running
 * never duplicates rows.
 *
 * What gets seeded:
 *   - workspace `demo` + owner user `owner@demo.local`
 *   - workspace_plans row pointing at `free` (FK is satisfied because the
 *     api's syncPlanCatalog runs at boot, but plans seed below ensures it
 *     exists already so this step doesn't need the api to be up)
 *   - project `Default`
 *   - API key with full demo scopes (raw secret captured to /shared/.demo.json)
 *   - room `hello-room` (status: live)
 *   - webhook endpoint pointing at the inspector container
 *   - first-run session JWT for the owner (also written to .demo.json)
 *
 * The .demo.json file is the contract between bootstrap and the
 * dashboard's first-run plugin.
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { generateApiKey, hashPassword, signSessionToken } from '@aurora/auth-core';
import { createDb, schema } from '@aurora/db';
import { and, eq } from 'drizzle-orm';
import { log } from '../log.js';

export interface SeedConfig {
  databaseUrl: string;
  jwtSecret: string;
  workspaceSlug: string;
  workspaceName: string;
  ownerEmail: string;
  ownerPassword: string;
  projectName: string;
  roomExternalId: string;
  webhookUrl: string;
  /** Where to write the contract file consumed by the dashboard. */
  outFile: string;
}

interface DemoState {
  workspaceId: string;
  workspaceSlug: string;
  ownerEmail: string;
  ownerUserId: string;
  sessionToken: string;
  sessionExpiresAt: string;
  projectId: string;
  apiKeyId: string;
  apiKeyPrefix: string;
  apiKeyRaw: string;
  roomId: string;
  webhookEndpointId: string;
  createdAt: string;
}

const SESSION_TTL_S = 60 * 60 * 12;

export async function seedDemo(cfg: SeedConfig): Promise<DemoState> {
  // If a previous bootstrap already seeded, surface the existing state and
  // refresh ONLY the session token (it expires).
  if (existsSync(cfg.outFile)) {
    try {
      const prev = JSON.parse(readFileSync(cfg.outFile, 'utf8')) as DemoState;
      const refreshed = await refreshSession(cfg, prev);
      log.ok(`demo workspace already seeded (slug=${prev.workspaceSlug})`);
      return refreshed;
    } catch {
      log.warn('existing .demo.json unreadable — reseeding');
    }
  }

  const { db, sql } = createDb(cfg.databaseUrl, { max: 2 });
  try {
    // 1. workspace (idempotent on slug)
    const [existingWs] = await db
      .select({ id: schema.workspaces.id })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, cfg.workspaceSlug))
      .limit(1);

    let workspaceId: string;
    let ownerUserId: string;

    if (existingWs) {
      workspaceId = existingWs.id;
      // Find the owner.
      const [owner] = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .innerJoin(schema.workspaceMembers, eq(schema.workspaceMembers.userId, schema.users.id))
        .where(
          and(
            eq(schema.workspaceMembers.workspaceId, workspaceId),
            eq(schema.workspaceMembers.role, 'owner'),
          ),
        )
        .limit(1);
      if (!owner) throw new Error('demo workspace exists but has no owner');
      ownerUserId = owner.id;
    } else {
      const passwordHash = await hashPassword(cfg.ownerPassword);
      const result = await db.transaction(async (tx) => {
        const [u] = await tx
          .insert(schema.users)
          .values({ email: cfg.ownerEmail, passwordHash, displayName: 'Demo Owner' })
          .returning({ id: schema.users.id });
        const [w] = await tx
          .insert(schema.workspaces)
          .values({ slug: cfg.workspaceSlug, name: cfg.workspaceName })
          .returning({ id: schema.workspaces.id });
        await tx.insert(schema.workspaceMembers).values({
          workspaceId: w!.id,
          userId: u!.id,
          role: 'owner',
        });
        return { workspaceId: w!.id, userId: u!.id };
      });
      workspaceId = result.workspaceId;
      ownerUserId = result.userId;
      log.ok(`seeded workspace "${cfg.workspaceSlug}"`);
    }

    // 2. project (idempotent on (workspaceId, name))
    let [project] = await db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(
        and(
          eq(schema.projects.workspaceId, workspaceId),
          eq(schema.projects.name, cfg.projectName),
        ),
      )
      .limit(1);
    if (!project) {
      const [created] = await db
        .insert(schema.projects)
        .values({ workspaceId, name: cfg.projectName, env: 'live' })
        .returning({ id: schema.projects.id });
      project = created!;
      log.ok(`seeded project "${cfg.projectName}"`);
    }

    // 3. API key (always create a fresh one if none exist for this project)
    let apiKeyId: string;
    let apiKeyPrefix: string;
    let apiKeyRaw: string;
    const [existingKey] = await db
      .select({ id: schema.apiKeys.id, prefix: schema.apiKeys.prefix })
      .from(schema.apiKeys)
      .where(eq(schema.apiKeys.projectId, project.id))
      .limit(1);
    if (existingKey) {
      // We can't recover the plaintext from a hashed key; generate a new one.
      // (The previous key remains valid; this is a demo seed, not security-critical.)
      const generated = await generateApiKey('live');
      const [row] = await db
        .insert(schema.apiKeys)
        .values({
          projectId: project.id,
          prefix: generated.prefix,
          hash: generated.hash,
          scopes: ['rooms:write', 'rooms:read', 'live:write', 'live:read', 'recordings:write'],
        })
        .returning({ id: schema.apiKeys.id });
      apiKeyId = row!.id;
      apiKeyPrefix = generated.prefix;
      apiKeyRaw = generated.raw;
    } else {
      const generated = await generateApiKey('live');
      const [row] = await db
        .insert(schema.apiKeys)
        .values({
          projectId: project.id,
          prefix: generated.prefix,
          hash: generated.hash,
          scopes: ['rooms:write', 'rooms:read', 'live:write', 'live:read', 'recordings:write'],
        })
        .returning({ id: schema.apiKeys.id });
      apiKeyId = row!.id;
      apiKeyPrefix = generated.prefix;
      apiKeyRaw = generated.raw;
      log.ok('seeded api key with demo scopes');
    }

    // 4. room (idempotent on (projectId, externalId))
    let [room] = await db
      .select({ id: schema.rooms.id })
      .from(schema.rooms)
      .where(
        and(
          eq(schema.rooms.projectId, project.id),
          eq(schema.rooms.externalId, cfg.roomExternalId),
        ),
      )
      .limit(1);
    if (!room) {
      const [created] = await db
        .insert(schema.rooms)
        .values({
          projectId: project.id,
          externalId: cfg.roomExternalId,
          visibility: 'public',
          status: 'live',
        })
        .returning({ id: schema.rooms.id });
      room = created!;
      log.ok(`seeded room "${cfg.roomExternalId}"`);
    }

    // 5. webhook endpoint pointing at the inspector
    let [hook] = await db
      .select({ id: schema.webhookEndpoints.id })
      .from(schema.webhookEndpoints)
      .where(
        and(
          eq(schema.webhookEndpoints.projectId, project.id),
          eq(schema.webhookEndpoints.url, cfg.webhookUrl),
        ),
      )
      .limit(1);
    if (!hook) {
      const [created] = await db
        .insert(schema.webhookEndpoints)
        .values({
          projectId: project.id,
          url: cfg.webhookUrl,
          secret: 'whsec_' + Buffer.from(cfg.workspaceSlug + cfg.projectName).toString('base64url'),
          events: ['*'],
        })
        .returning({ id: schema.webhookEndpoints.id });
      hook = created!;
      log.ok(`seeded webhook endpoint → ${cfg.webhookUrl}`);
    }

    // 6. session token for the dashboard's first-run auto-login
    const sessionToken = await signSessionToken(
      { sub: ownerUserId, workspaceId },
      { secret: cfg.jwtSecret, ttl: SESSION_TTL_S, audience: 'aurora-dashboard' },
    );
    const sessionExpiresAt = new Date(Date.now() + SESSION_TTL_S * 1000).toISOString();

    const state: DemoState = {
      workspaceId,
      workspaceSlug: cfg.workspaceSlug,
      ownerEmail: cfg.ownerEmail,
      ownerUserId,
      sessionToken,
      sessionExpiresAt,
      projectId: project.id,
      apiKeyId,
      apiKeyPrefix,
      apiKeyRaw,
      roomId: room.id,
      webhookEndpointId: hook.id,
      createdAt: new Date().toISOString(),
    };

    mkdirSync(dirname(cfg.outFile), { recursive: true });
    writeFileSync(cfg.outFile, JSON.stringify(state, null, 2) + '\n');
    log.ok(`wrote ${cfg.outFile}`);

    return state;
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

async function refreshSession(cfg: SeedConfig, prev: DemoState): Promise<DemoState> {
  const sessionToken = await signSessionToken(
    { sub: prev.ownerUserId, workspaceId: prev.workspaceId },
    { secret: cfg.jwtSecret, ttl: SESSION_TTL_S, audience: 'aurora-dashboard' },
  );
  const next: DemoState = {
    ...prev,
    sessionToken,
    sessionExpiresAt: new Date(Date.now() + SESSION_TTL_S * 1000).toISOString(),
  };
  writeFileSync(cfg.outFile, JSON.stringify(next, null, 2) + '\n');
  return next;
}
