#!/usr/bin/env node
/**
 * Aurora Realtime — load test entrypoint.
 *
 * Compose: API + worker must be running. Provide an API key with
 * scopes rooms:write + live:write.
 *
 * Example:
 *   pnpm --filter @aurora/loadtest dev -- \
 *     --scenario=storm --api-key=ak_live_… --concurrency=200 --duration=60
 */
import { AuroraClient } from './aurora-client.js';
import { SimClient } from './client.js';
import { parseConfig } from './config.js';
import { Counters, LatencyHistogram } from './metrics.js';
import { runScenario } from './scenarios.js';

async function main() {
  const cfg = parseConfig();
  const log = (line: string) => {
    if (!cfg.quiet) console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`);
  };

  log(`scenario=${cfg.scenario} concurrency=${cfg.concurrency} duration=${cfg.durationSeconds}s`);

  const api = new AuroraClient(cfg.apiBase, cfg.apiKey);
  let roomId = cfg.roomId;
  if (!roomId) {
    const room = await api.createRoom();
    roomId = room.id;
    log(`created room ${roomId}`);
  } else {
    log(`reusing room ${roomId}`);
  }

  const counters = new Counters();
  const connectMs = new LatencyHistogram();

  const pool: SimClient[] = [];
  for (let i = 0; i < cfg.concurrency; i++) {
    pool.push(
      new SimClient(`load-${process.pid}-${i.toString(36)}`, {
        api,
        apiBase: cfg.apiBase,
        roomId,
        heartbeatMs: cfg.heartbeatSeconds * 1000,
        metrics: { counters, connectMs },
      }),
    );
  }

  const start = Date.now();
  await runScenario({ cfg, pool, log });
  const elapsed = ((Date.now() - start) / 1000).toFixed(1);

  // Give the API a beat to record final disconnects before we print.
  await new Promise((resolve) => setTimeout(resolve, 500));

  const summary = {
    scenario: cfg.scenario,
    elapsedSeconds: Number(elapsed),
    counters: counters.snapshot(),
    connectLatencyMs: connectMs.summary(),
  };
  console.log('\n=== loadtest summary ===');
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('loadtest failed:', err);
  process.exit(1);
});
