/**
 * Workspace platform configuration: branding, embed customization, allowed
 * origins, token TTLs, webhook signing version.
 *
 * Lazy default-row insertion: the row is created on first read so that
 * existing workspaces (which predate this feature) do not require a
 * one-shot backfill.
 */
import { schema, type DbClient } from '@aurora/db';
import { eq } from 'drizzle-orm';

export interface BrandingConfig {
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  displayName?: string;
}

export interface EmbedConfig {
  theme?: 'light' | 'dark' | 'auto';
  layout?: 'default' | 'compact' | 'theater';
  customCss?: string;
}

export interface WorkspaceConfig {
  workspaceId: string;
  branding: BrandingConfig;
  embed: EmbedConfig;
  allowedOrigins: string[];
  embedTokenTtlSeconds: number;
  sessionTokenTtlSeconds: number;
  webhookSigningVersion: string;
  metadata: Record<string, unknown>;
}

const DEFAULTS: Omit<WorkspaceConfig, 'workspaceId'> = {
  branding: {},
  embed: {},
  allowedOrigins: [],
  embedTokenTtlSeconds: 300,
  sessionTokenTtlSeconds: 12 * 60 * 60,
  webhookSigningVersion: 'v1',
  metadata: {},
};

export class WorkspaceConfigService {
  constructor(private readonly db: DbClient) {}

  async get(workspaceId: string): Promise<WorkspaceConfig> {
    const [row] = await this.db
      .select()
      .from(schema.workspaceConfigs)
      .where(eq(schema.workspaceConfigs.workspaceId, workspaceId))
      .limit(1);

    if (row) {
      return {
        workspaceId,
        branding: row.branding as BrandingConfig,
        embed: row.embed as EmbedConfig,
        allowedOrigins: row.allowedOrigins,
        embedTokenTtlSeconds: row.embedTokenTtlSeconds,
        sessionTokenTtlSeconds: row.sessionTokenTtlSeconds,
        webhookSigningVersion: row.webhookSigningVersion,
        metadata: row.metadata as Record<string, unknown>,
      };
    }

    // Lazy insert defaults so subsequent reads are cheap.
    await this.db.insert(schema.workspaceConfigs).values({ workspaceId }).onConflictDoNothing();
    return { workspaceId, ...DEFAULTS };
  }

  async update(
    workspaceId: string,
    patch: Partial<Omit<WorkspaceConfig, 'workspaceId'>>,
  ): Promise<WorkspaceConfig> {
    // Ensure row exists.
    await this.db.insert(schema.workspaceConfigs).values({ workspaceId }).onConflictDoNothing();

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (patch.branding !== undefined) updates.branding = patch.branding;
    if (patch.embed !== undefined) updates.embed = patch.embed;
    if (patch.allowedOrigins !== undefined) updates.allowedOrigins = patch.allowedOrigins;
    if (patch.embedTokenTtlSeconds !== undefined)
      updates.embedTokenTtlSeconds = patch.embedTokenTtlSeconds;
    if (patch.sessionTokenTtlSeconds !== undefined)
      updates.sessionTokenTtlSeconds = patch.sessionTokenTtlSeconds;
    if (patch.webhookSigningVersion !== undefined)
      updates.webhookSigningVersion = patch.webhookSigningVersion;
    if (patch.metadata !== undefined) updates.metadata = patch.metadata;

    await this.db
      .update(schema.workspaceConfigs)
      .set(updates)
      .where(eq(schema.workspaceConfigs.workspaceId, workspaceId));

    return this.get(workspaceId);
  }

  /** Validate a request's Origin against the workspace's allowed list. */
  async isOriginAllowed(workspaceId: string, origin: string): Promise<boolean> {
    if (!origin) return false;
    const cfg = await this.get(workspaceId);
    if (cfg.allowedOrigins.length === 0) return true; // unset = open
    return cfg.allowedOrigins.includes(origin) || cfg.allowedOrigins.includes('*');
  }
}
