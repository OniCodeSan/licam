/**
 * Loadtest CLI argument parsing.
 * Lightweight (no commander dep) — same shape as `--key=value`.
 */
import { parseArgs } from 'node:util';

export type Scenario = 'steady' | 'storm' | 'fanout' | 'mixed' | 'endurance';

export interface LoadtestConfig {
  scenario: Scenario;
  /** API HTTP base, e.g. http://localhost:3000 */
  apiBase: string;
  /** Required: API key with scopes rooms:write + live:write. */
  apiKey: string;
  /** Reuse an existing roomId; otherwise we create a fresh one. */
  roomId?: string;
  /** Concurrency: number of simulated clients. */
  concurrency: number;
  /** Total wall-clock duration of the test, seconds. */
  durationSeconds: number;
  /** Heartbeat interval per client, seconds. */
  heartbeatSeconds: number;
  /** Reconnect window for the storm scenario, seconds. */
  reconnectWindowSeconds: number;
  /** When to start ramping clients in (per second). 0 = all at once. */
  rampUpPerSecond: number;
  /** Quiet mode: only print the summary. */
  quiet: boolean;
}

export const DEFAULTS: LoadtestConfig = {
  scenario: 'steady',
  apiBase: 'http://localhost:3000',
  apiKey: '',
  concurrency: 50,
  durationSeconds: 30,
  heartbeatSeconds: 15,
  reconnectWindowSeconds: 5,
  rampUpPerSecond: 50,
  quiet: false,
};

export function parseConfig(argv = process.argv.slice(2)): LoadtestConfig {
  const { values } = parseArgs({
    args: argv,
    strict: false,
    options: {
      scenario: { type: 'string' },
      'api-base': { type: 'string' },
      'api-key': { type: 'string' },
      'room-id': { type: 'string' },
      concurrency: { type: 'string' },
      duration: { type: 'string' },
      heartbeat: { type: 'string' },
      'reconnect-window': { type: 'string' },
      'ramp-up': { type: 'string' },
      quiet: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });

  if (values.help) {
    printHelp();
    process.exit(0);
  }

  const apiKey = (values['api-key'] as string) ?? process.env.AURORA_API_KEY ?? '';
  if (!apiKey) {
    console.error('error: --api-key (or AURORA_API_KEY env) is required');
    process.exit(2);
  }

  return {
    scenario: (values.scenario as Scenario) ?? DEFAULTS.scenario,
    apiBase: (values['api-base'] as string) ?? process.env.AURORA_API_BASE ?? DEFAULTS.apiBase,
    apiKey,
    roomId: values['room-id'] as string | undefined,
    concurrency: numOr(values.concurrency, DEFAULTS.concurrency),
    durationSeconds: numOr(values.duration, DEFAULTS.durationSeconds),
    heartbeatSeconds: numOr(values.heartbeat, DEFAULTS.heartbeatSeconds),
    reconnectWindowSeconds: numOr(values['reconnect-window'], DEFAULTS.reconnectWindowSeconds),
    rampUpPerSecond: numOr(values['ramp-up'], DEFAULTS.rampUpPerSecond),
    quiet: Boolean(values.quiet),
  };
}

function numOr(v: unknown, def: number): number {
  if (typeof v === 'string') return Number.parseInt(v, 10) || def;
  return def;
}

function printHelp() {
  console.log(`Aurora Realtime — load test harness

Usage:
  pnpm --filter @aurora/loadtest dev -- \\
    --scenario=steady --api-base=http://localhost:3000 \\
    --api-key=ak_live_… --concurrency=200 --duration=60

Scenarios:
  steady   Each client connects once and idles with heartbeats.
  storm    Each client repeatedly reconnects within a tight window.
  fanout   Clients connect; one elected client floods reactions; others observe.
  mixed    A blend of all of the above.

Flags:
  --scenario <name>           default: steady
  --api-base <url>            default: http://localhost:3000
  --api-key <ak_live_…>       required (or AURORA_API_KEY env)
  --room-id <uuid>            reuse an existing room (otherwise create one)
  --concurrency <N>           default: 50
  --duration <seconds>        default: 30
  --heartbeat <seconds>       default: 15
  --reconnect-window <secs>   storm scenario only — default: 5
  --ramp-up <per-second>      default: 50 (0 = all at once)
  --quiet                     only print the final summary
  --help
`);
}
