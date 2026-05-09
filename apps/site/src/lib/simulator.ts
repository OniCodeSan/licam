/**
 * The "live" feel comes from this module. One simulator drives every
 * runtime-flavored widget on the page: dashboard mock, status strip,
 * webhook feed, queue depth, reconnect diagnostics.
 *
 * Deterministic per (seed, time tick) so two visitors at the same moment
 * see the same state — gives the "this is one runtime" feeling.
 *
 * No network. No real timers when reduced-motion is requested (the strip
 * still shows a static snapshot but lines stop scrolling).
 */
import { mulberry32, pickFrom, randInt } from './seedRandom';

export type Subsystem = 'postgres' | 'redis' | 'workers' | 'events' | 'webhooks' | 'recordings';

export type EventKind =
  | 'viewer.joined'
  | 'viewer.left'
  | 'chat.received'
  | 'reaction.batch'
  | 'recording.started'
  | 'recording.completed'
  | 'webhook.delivered'
  | 'webhook.retrying'
  | 'mod.hide'
  | 'mod.kick';

export interface SimEvent {
  id: number;
  ts: string; // hh:mm:ss
  kind: EventKind;
  identity?: string;
  room?: string;
  meta?: string;
}

export interface WebhookRow {
  id: string;
  event: string;
  endpoint: string;
  status: 'success' | 'pending' | 'retrying' | 'dlq';
  latencyMs: number;
  age: string;
}

export interface ReconnectRow {
  identity: string;
  joined: number;
  left: number;
  churn: number;
  lastReason: string;
}

export interface SimulatorState {
  events: SimEvent[];
  metrics: {
    activeRooms: number;
    connections: number;
    eventStreamLatencyMs: number;
    workerHeartbeatAgeMs: number;
    queueDepthHistory: number[]; // last 24 ticks
  };
  webhooks: WebhookRow[];
  reconnects: ReconnectRow[];
  beacons: Record<Subsystem, { status: 'ok' | 'warn'; latencyMs: number }>;
}

const IDENTITIES = [
  'ada-04',
  'turing-12',
  'lovelace-08',
  'hopper-19',
  'knuth-02',
  'shannon-31',
  'curie-15',
  'neumann-22',
];
const ROOMS = ['r/abc-9d', 'r/d2c-77', 'r/8ee-12', 'r/0ab-31'];
const KINDS_WEIGHTED: { kind: EventKind; weight: number }[] = [
  { kind: 'viewer.joined', weight: 4 },
  { kind: 'viewer.left', weight: 2 },
  { kind: 'chat.received', weight: 5 },
  { kind: 'reaction.batch', weight: 3 },
  { kind: 'webhook.delivered', weight: 3 },
  { kind: 'recording.started', weight: 1 },
  { kind: 'recording.completed', weight: 1 },
  { kind: 'mod.hide', weight: 1 },
];

function pickKind(rand: () => number): EventKind {
  const total = KINDS_WEIGHTED.reduce((s, k) => s + k.weight, 0);
  const target = rand() * total;
  let acc = 0;
  for (const k of KINDS_WEIGHTED) {
    acc += k.weight;
    if (target <= acc) return k.kind;
  }
  return 'viewer.joined';
}

function buildEvent(rand: () => number, id: number, now: Date): SimEvent {
  const kind = pickKind(rand);
  const identity = pickFrom(rand, IDENTITIES);
  const room = pickFrom(rand, ROOMS);
  let meta: string | undefined;
  if (kind === 'reaction.batch')
    meta = `kind=${pickFrom(rand, ['heart', 'fire', 'wow', 'clap'])} ×${randInt(rand, 2, 9)}`;
  if (kind === 'webhook.delivered')
    meta = `evt_${((rand() * 1e6) | 0).toString(36)} ${randInt(rand, 12, 220)}ms`;
  if (kind === 'recording.started') meta = '720p mp4';
  if (kind === 'recording.completed') meta = `${randInt(rand, 20, 740)}s ${randInt(rand, 4, 64)}MB`;
  return {
    id,
    ts: now.toISOString().slice(11, 19),
    kind,
    identity:
      kind.startsWith('viewer.') || kind === 'chat.received' || kind.startsWith('mod.')
        ? identity
        : undefined,
    room: kind !== 'webhook.delivered' && kind !== 'webhook.retrying' ? room : undefined,
    meta,
  };
}

interface SimulatorOptions {
  seed?: number;
  /** Generate one new event every N ms. Default 700. */
  intervalMs?: number;
  /** Pause emission entirely (used when prefers-reduced-motion). */
  paused?: boolean;
}

export function createSimulator(opts: SimulatorOptions = {}): {
  subscribe: (cb: (s: SimulatorState) => void) => () => void;
  destroy: () => void;
} {
  const interval = opts.intervalMs ?? 700;
  const rand = mulberry32(opts.seed ?? 0xa17071a);
  let counter = 1;

  // Bootstrap with a stable backlog so the first paint isn't empty.
  const events: SimEvent[] = [];
  const startTime = new Date(Date.now() - 12_000);
  for (let i = 0; i < 8; i++) {
    events.push(buildEvent(rand, counter++, new Date(startTime.getTime() + i * 1500)));
  }

  const queueDepthHistory: number[] = [];
  for (let i = 0; i < 24; i++) queueDepthHistory.push(randInt(rand, 2, 18));

  const webhooks: WebhookRow[] = [];
  for (let i = 0; i < 6; i++) {
    webhooks.push({
      id: `wd_${((rand() * 1e6) | 0).toString(36)}`,
      event: pickFrom(rand, [
        'live.started',
        'viewer.joined',
        'recording.completed',
        'chat.message',
      ]),
      endpoint: pickFrom(rand, [
        'inspector:4040/hook',
        'app.acme.io/aurora',
        'api.bridgewater.edu/hooks',
      ]),
      status: pickFrom(rand, ['success', 'success', 'success', 'pending', 'retrying']),
      latencyMs: randInt(rand, 20, 280),
      age: `${randInt(rand, 1, 12)}s ago`,
    });
  }

  const reconnects: ReconnectRow[] = IDENTITIES.slice(0, 5).map((id) => {
    const joined = randInt(rand, 2, 9);
    const left = randInt(rand, 1, joined);
    return {
      identity: id,
      joined,
      left,
      churn: joined + left,
      lastReason: pickFrom(rand, ['disconnected', 'left', 'kicked']),
    };
  });

  const beacons: SimulatorState['beacons'] = {
    postgres: { status: 'ok', latencyMs: 3 },
    redis: { status: 'ok', latencyMs: 1 },
    workers: { status: 'ok', latencyMs: 0 },
    events: { status: 'ok', latencyMs: 4 },
    webhooks: { status: 'ok', latencyMs: 0 },
    recordings: { status: 'ok', latencyMs: 0 },
  };

  let state: SimulatorState = {
    events: events.slice(-50),
    metrics: {
      activeRooms: randInt(rand, 3, 6),
      connections: randInt(rand, 80, 160),
      eventStreamLatencyMs: 4,
      workerHeartbeatAgeMs: 1200,
      queueDepthHistory,
    },
    webhooks,
    reconnects,
    beacons,
  };

  const subscribers = new Set<(s: SimulatorState) => void>();
  const emit = (): void => {
    for (const cb of subscribers) cb(state);
  };

  const tick = (): void => {
    if (opts.paused) return;
    const now = new Date();

    // 1. new event line
    state.events = [...state.events, buildEvent(rand, counter++, now)].slice(-50);

    // 2. small metric jitter
    state.metrics = {
      ...state.metrics,
      connections: clamp(state.metrics.connections + randInt(rand, -3, 4), 60, 200),
      eventStreamLatencyMs: clamp(state.metrics.eventStreamLatencyMs + randInt(rand, -1, 1), 1, 12),
      workerHeartbeatAgeMs: clamp(state.metrics.workerHeartbeatAgeMs + 700, 700, 30_000),
      queueDepthHistory: [...state.metrics.queueDepthHistory.slice(1), randInt(rand, 1, 22)],
    };

    // 3. occasional beacon degradation, then recovery (~1 in 40 ticks → ~30s)
    if (rand() < 1 / 40) {
      const sub = pickFrom(rand, Object.keys(beacons) as Subsystem[]);
      state.beacons = {
        ...state.beacons,
        [sub]: { status: 'warn', latencyMs: randInt(rand, 80, 240) },
      };
      window.setTimeout(
        () => {
          state.beacons = {
            ...state.beacons,
            [sub]: { status: 'ok', latencyMs: randInt(rand, 1, 8) },
          };
          emit();
        },
        randInt(rand, 4_000, 8_000),
      );
    }

    // 4. webhook age tick
    state.webhooks = state.webhooks.map((w) => ({
      ...w,
      age: bumpAge(w.age),
    }));

    state = { ...state };
    emit();
  };

  const handle = window.setInterval(tick, interval);

  return {
    subscribe(cb) {
      subscribers.add(cb);
      cb(state); // immediate
      return () => subscribers.delete(cb);
    },
    destroy() {
      window.clearInterval(handle);
      subscribers.clear();
    },
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function bumpAge(age: string): string {
  // very lazy "n s ago" → "n+1 s ago"
  const m = /^(\d+)s ago$/.exec(age);
  if (!m) return age;
  const n = Number.parseInt(m[1]!, 10) + 1;
  return n >= 60 ? '1m ago' : `${n}s ago`;
}
