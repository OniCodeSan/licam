/**
 * Scenario implementations.
 * Each gets a pool of `SimClient`s + the global config. They run for
 * `durationSeconds` and then `destroy()` every client.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import type { SimClient } from './client.js';
import type { LoadtestConfig } from './config.js';

export interface ScenarioContext {
  cfg: LoadtestConfig;
  pool: SimClient[];
  log: (line: string) => void;
}

export async function runScenario(ctx: ScenarioContext): Promise<void> {
  switch (ctx.cfg.scenario) {
    case 'steady':
      return steady(ctx);
    case 'storm':
      return storm(ctx);
    case 'fanout':
      return fanout(ctx);
    case 'mixed':
      return mixed(ctx);
    case 'endurance':
      return endurance(ctx);
  }
}

/**
 * Each client connects once and idles with heartbeats until duration ends.
 * Validates: connect throughput, sustained heartbeats, clean teardown.
 */
async function steady(ctx: ScenarioContext): Promise<void> {
  await rampUpConnect(ctx);
  await sleep(ctx.cfg.durationSeconds * 1000);
  ctx.log('steady: ramping down');
  for (const c of ctx.pool) c.destroy();
}

/**
 * Each client repeatedly connects → waits 0–`reconnectWindow` ms → disconnects
 * → reconnects, churning the gateway. Validates: reconnect correctness,
 * orphan cleanup pressure, idempotent participant insert under churn.
 */
async function storm(ctx: ScenarioContext): Promise<void> {
  const stop = Date.now() + ctx.cfg.durationSeconds * 1000;

  await Promise.all(
    ctx.pool.map(async (c) => {
      while (Date.now() < stop) {
        try {
          await c.connectOnce();
        } catch {
          /* counters cover this */
        }
        const dwellMs = Math.random() * ctx.cfg.reconnectWindowSeconds * 1000;
        await sleep(dwellMs);
        c.disconnect();
        await sleep(50 + Math.random() * 200);
      }
      c.destroy();
    }),
  );
}

/**
 * One elected client floods reactions; the rest observe. We currently lack a
 * reaction:send WS event (that lands in a later phase). For now this scenario
 * functions as a "many-observers, low producer rate" stress on the broadcast
 * path — useful for validating the future fanout architecture.
 */
async function fanout(ctx: ScenarioContext): Promise<void> {
  await rampUpConnect(ctx);
  ctx.log('fanout: pool connected; soaking');
  await sleep(ctx.cfg.durationSeconds * 1000);
  for (const c of ctx.pool) c.destroy();
}

async function mixed(ctx: ScenarioContext): Promise<void> {
  // Half the pool is steady, half is storm.
  const cut = Math.floor(ctx.pool.length / 2);
  const steadyClients = ctx.pool.slice(0, cut);
  const stormClients = ctx.pool.slice(cut);

  // Connect the steady half once.
  await Promise.all(
    steadyClients.map((c) =>
      c.connectOnce().catch(() => {
        /* counters cover this */
      }),
    ),
  );

  const stop = Date.now() + ctx.cfg.durationSeconds * 1000;
  await Promise.all([
    sleep(ctx.cfg.durationSeconds * 1000),
    Promise.all(
      stormClients.map(async (c) => {
        while (Date.now() < stop) {
          try {
            await c.connectOnce();
          } catch {
            /* counters cover this */
          }
          await sleep(Math.random() * ctx.cfg.reconnectWindowSeconds * 1000);
          c.disconnect();
          await sleep(50 + Math.random() * 200);
        }
      }),
    ),
  ]);

  for (const c of ctx.pool) c.destroy();
}

/**
 * Long-running endurance scenario. Connect once, idle with heartbeats, but
 * sprinkle in a periodic 1-in-N random reconnect to simulate real client
 * churn over multi-hour sessions. Periodically logs RSS so the operator can
 * spot memory leaks.
 */
async function endurance(ctx: ScenarioContext): Promise<void> {
  await rampUpConnect(ctx);
  ctx.log('endurance: pool connected; entering soak loop');

  const stop = Date.now() + ctx.cfg.durationSeconds * 1000;
  const reconnectChance = 0.02; // ~2% per minute
  const reconnectIntervalMs = 60_000;

  // Memory profile every 5 minutes.
  const memTimer = setInterval(() => {
    const mem = process.memoryUsage();
    ctx.log(
      `endurance: rss=${(mem.rss / 1024 / 1024).toFixed(1)}MB heapUsed=${(mem.heapUsed / 1024 / 1024).toFixed(1)}MB`,
    );
  }, 5 * 60_000);

  try {
    while (Date.now() < stop) {
      await sleep(reconnectIntervalMs);
      // Walk the pool and bounce random clients.
      for (const client of ctx.pool) {
        if (Math.random() < reconnectChance && client.isConnected()) {
          client.disconnect();
          await sleep(50 + Math.random() * 200);
          await client.connectOnce().catch(() => {
            /* counters cover this */
          });
        }
      }
    }
  } finally {
    clearInterval(memTimer);
  }
  for (const c of ctx.pool) c.destroy();
}

async function rampUpConnect(ctx: ScenarioContext): Promise<void> {
  const ramp = ctx.cfg.rampUpPerSecond;
  if (ramp <= 0) {
    await Promise.all(
      ctx.pool.map((c) =>
        c.connectOnce().catch(() => {
          /* counters cover this */
        }),
      ),
    );
    return;
  }
  for (let i = 0; i < ctx.pool.length; i += ramp) {
    const slice = ctx.pool.slice(i, i + ramp);
    void Promise.all(
      slice.map((c) =>
        c.connectOnce().catch(() => {
          /* counters cover this */
        }),
      ),
    );
    await sleep(1000);
  }
}
