/**
 * Shapes the dashboard reads from the API. Hand-typed (not generated)
 * because we touch a small subset and want zero codegen friction in the
 * plug-and-play flow.
 */
export interface FirstRunPayload {
  status: 'ready';
  workspace: { id: string; slug: string };
  owner: { id: string; email: string };
  sessionToken: string;
  sessionExpiresAt: string;
  project: { id: string };
  apiKey: { id: string; prefix: string; raw: string };
  room: { id: string };
  webhookEndpointId: string;
  createdAt: string;
}

export type CheckStatus = 'ok' | 'degraded' | 'down';

export interface CheckResult {
  status: CheckStatus;
  latencyMs?: number;
  detail?: string;
  meta?: Record<string, unknown>;
}

export interface SystemStatus {
  status: CheckStatus;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
  checks: {
    postgres: CheckResult;
    redis: CheckResult;
    livekit: CheckResult;
    minio: CheckResult;
    worker: CheckResult;
    events: CheckResult;
    webhooks: CheckResult;
  };
}

export interface JoinTokenResponse {
  embedToken: string;
  embedExpiresIn: number;
  livekitUrl: string;
  livekitToken: string;
  roomId: string;
  sessionId: string;
  identity: string;
  role: string;
}
