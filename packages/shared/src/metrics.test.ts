import { describe, expect, it } from 'vitest';
import { metrics, registry } from './metrics.js';

describe('metrics registry', () => {
  it('exposes the canonical metric set', async () => {
    metrics.wsConnectTotal.inc({ result: 'ok', reason: 'ok' });
    metrics.wsConnectionsActive.inc();
    metrics.eventPublishedTotal.inc({ type: 'viewer.joined' });

    const text = await registry.metrics();
    expect(text).toContain('aurora_ws_connect_total');
    expect(text).toContain('aurora_ws_connections_active');
    expect(text).toContain('aurora_event_published_total');
    expect(text).toContain('aurora_room_participants');
    expect(text).toContain('aurora_redis_op_duration_seconds');
    expect(text).toContain('aurora_reaper_run_total');
  });

  it('all metric names are aurora-prefixed', async () => {
    const text = await registry.metrics();
    // Every HELP line starts with "# HELP <metric_name>"
    const helpLines = text.split('\n').filter((l) => l.startsWith('# HELP '));
    for (const line of helpLines) {
      const name = line.split(' ')[2];
      expect(name).toMatch(/^aurora_/);
    }
  });
});
