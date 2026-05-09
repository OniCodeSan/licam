/**
 * Remediation registry — every well-known error code maps to a human
 * remediation block. Surfaced to operators via:
 *   - HTTP responses (`error.remediation` field)
 *   - dashboard error toasts (renders commands as copy-clickable)
 *   - bootstrap / install scripts (pretty-printed at exit)
 *
 * Adding a new entry: write the code, the user-facing summary, and the
 * exact commands the user should run. Avoid linking to docs as the only
 * fix — operators want commands, not a tab to read.
 */
export interface Remediation {
  /** One-sentence explanation of what's wrong. */
  summary: string;
  /** Copy-pasteable shell commands that fix it, in order. */
  commands?: string[];
  /** Optional link to the troubleshooting page. */
  docsUrl?: string;
}

const docs = (slug: string): string => `https://github.com/OniCodeSan/licam#${slug}`;

const REMEDIATIONS: Record<string, Remediation> = {
  // ---------- configuration ----------
  'config_invalid:JWT_SECRET': {
    summary: 'JWT_SECRET is required in production and must be ≥16 chars.',
    commands: [
      'openssl rand -base64 32 | tr -d "\\n"',
      'echo "JWT_SECRET=<paste>" >> .env',
      'make up',
    ],
    docsUrl: docs('rotating-jwt-secret'),
  },
  'config_invalid:LIVEKIT_API_SECRET': {
    summary: 'LIVEKIT_API_SECRET is required in production.',
    commands: ['openssl rand -hex 32', 'echo "LIVEKIT_API_SECRET=<paste>" >> .env', 'make up'],
  },
  'config_invalid:AURORA_DOMAIN': {
    summary: 'Aurora needs a public hostname to mint embed-token URLs.',
    commands: ['echo "AURORA_DOMAIN=app.acme.com" >> .env', 'make up'],
  },
  'config_invalid:DATABASE_URL': {
    summary: 'DATABASE_URL must be a valid postgres:// URL with sslmode=require in production.',
    commands: ['echo "DATABASE_URL=postgres://user:pass@host:5432/db?sslmode=require" >> .env'],
  },

  // ---------- infrastructure ----------
  db_unreachable: {
    summary: 'Postgres is not accepting connections.',
    commands: [
      'docker compose ps postgres',
      'docker compose logs --tail=50 postgres',
      'make up   # bring it back if it stopped',
    ],
  },
  redis_unreachable: {
    summary: 'Redis is not reachable.',
    commands: ['docker compose ps redis', 'docker compose logs --tail=50 redis'],
  },
  livekit_unreachable: {
    summary: 'LiveKit (the bundled media engine) is not reachable.',
    commands: ['docker compose ps livekit', 'docker compose logs --tail=50 livekit'],
  },
  bucket_missing: {
    summary: 'The recordings bucket does not exist on the configured S3 endpoint.',
    commands: ['docker compose restart bootstrap'],
  },
  bucket_no_access: {
    summary:
      'Aurora cannot write to the recordings bucket — the credentials are wrong or the bucket policy denies us.',
    commands: ['docker compose logs bootstrap'],
  },
  migrations_pending: {
    summary: 'Database schema is out of date — bootstrap needs to apply new migrations.',
    commands: ['docker compose restart bootstrap', 'docker compose logs bootstrap'],
  },

  // ---------- ports / OS ----------
  'port_in_use:80': {
    summary: 'Port 80 is already used by another process.',
    commands: ['lsof -nP -iTCP:80 -sTCP:LISTEN', 'echo "HTTP_PORT=8080" >> .env', 'make up'],
  },
  'port_in_use:3000': {
    summary: 'Port 3000 is already used by another process.',
    commands: ['echo "API_PORT=3001" >> .env', 'make up'],
  },
  'port_in_use:5180': {
    summary: 'Port 5180 (reference apps) is already used by another process.',
    commands: ['lsof -nP -iTCP:5180 -sTCP:LISTEN'],
  },

  // ---------- runtime ----------
  'quota_exceeded:api_request': {
    summary: 'Workspace exceeded the monthly API request quota.',
    commands: ['# upgrade the workspace plan via POST /v1/workspaces/{id}/plan'],
  },
  'quota_exceeded:recording_seconds': {
    summary: 'Workspace exceeded the monthly recording minutes quota.',
  },
  feature_disabled: {
    summary: 'Workspace plan does not include this feature.',
    commands: ['# upgrade the workspace plan via POST /v1/workspaces/{id}/plan'],
  },
};

/** Look up a remediation by code. Returns undefined for unknown codes. */
export function remediationFor(code: string | undefined): Remediation | undefined {
  if (!code) return undefined;
  if (REMEDIATIONS[code]) return REMEDIATIONS[code];
  // Allow matching the prefix (e.g. `feature_disabled:chat` → `feature_disabled`).
  const prefix = code.split(':')[0];
  if (prefix && REMEDIATIONS[prefix]) return REMEDIATIONS[prefix];
  return undefined;
}

/** Pretty-print a remediation for stderr / boot logs. */
export function formatRemediation(code: string, r: Remediation): string {
  const lines: string[] = [];
  lines.push(`✗ ${code}`);
  lines.push(`  ${r.summary}`);
  if (r.commands && r.commands.length > 0) {
    lines.push('');
    lines.push('  Try:');
    for (const cmd of r.commands) lines.push(`    ${cmd}`);
  }
  if (r.docsUrl) {
    lines.push('');
    lines.push(`  Docs: ${r.docsUrl}`);
  }
  return lines.join('\n');
}
