/**
 * Canonical usage metric names. Use these constants instead of string
 * literals so renames are caught at compile time and dashboards stay in
 * sync with code.
 */
export const USAGE_METRICS = {
  /** Every API request that resolved to a workspace. Quantity = 1. */
  apiRequest: 'api_request',
  /** Concurrent-second total — workspace-wide WS connection seconds. */
  wsConcurrentSeconds: 'ws_concurrent_seconds',
  /** Recording duration in seconds, recorded once per recording at completion. */
  recordingSeconds: 'recording_seconds',
  /** Webhook delivery success/failure (one per attempt that left the worker). */
  webhookDelivery: 'webhook_delivery',
  /** Estimated egress bytes (recording transfer + webhook payload + WS). */
  bandwidthBytes: 'bandwidth_bytes',
} as const;

export type UsageMetric = (typeof USAGE_METRICS)[keyof typeof USAGE_METRICS];

export const ALL_USAGE_METRICS: readonly UsageMetric[] = Object.values(USAGE_METRICS);
