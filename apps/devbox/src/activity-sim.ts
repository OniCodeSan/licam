/**
 * Activity simulator.
 *
 * Spins up N synthetic viewers against a demo room. Reads `.demo.json`
 * (produced by `pnpm seed:demo`) to find the api key + room id, then mints
 * embed tokens via the real REST flow and connects each viewer over WS.
 *
 * Output is meant to fill timelines and dashboards with believable
 * activity for evaluator demos. Not a load-test (use @aurora/loadtest for
 * that).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { io, type Socket } from 'socket.io-client';

interface Cli {
  apiBase: string;
  apiKey: string;
  roomId: string;
  viewers: number;
  durationSeconds: number;
  chatPerMinute: number;
  reactionsPerMinute: number;
  hostIdentity: string;
  modProb: number;
}

interface DemoState {
  apiBase: string;
  apiKey: string;
  roomId: string;
}

const FIRST_NAMES = ['ada', 'turing', 'lovelace', 'hopper', 'knuth', 'shannon', 'neumann', 'curie'];
const CHAT_LINES = [
  'hello from {name}',
  '{name}: this is great content',
  '+1 from {name}',
  '{name}: where can I find the slides?',
  '{name}: anyone else stuck on this?',
  '{name}: thanks for the demo',
  '{name}: question — how does the recording flow work?',
  '{name}: love it',
  '{name}: replay possible?',
];
const REACTION_KINDS = ['heart', 'fire', 'wow', 'clap', 'laugh'];

function loadDemoState(): DemoState | null {
  try {
    return JSON.parse(readFileSync(resolve(process.cwd(), '.demo.json'), 'utf8')) as DemoState;
  } catch {
    return null;
  }
}

function parseCli(): Cli {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    strict: false,
    options: {
      'api-base': { type: 'string' },
      'api-key': { type: 'string' },
      'room-id': { type: 'string' },
      viewers: { type: 'string' },
      duration: { type: 'string' },
      'chat-per-min': { type: 'string' },
      'reactions-per-min': { type: 'string' },
      'host-identity': { type: 'string' },
      'mod-prob': { type: 'string' },
    },
  });
  const num = (v: unknown, d: number): number =>
    typeof v === 'string' ? Number.parseFloat(v) || d : d;
  const state = loadDemoState();
  // Resolution order for each value: --flag → env var → .demo.json.
  // Env vars let containerised callers override the host-flavoured apiBase
  // baked into .demo.json (which uses localhost:3000) with `http://api:3000`.
  const apiBase = (values['api-base'] as string) ?? process.env.AURORA_API_BASE ?? state?.apiBase;
  const apiKey = (values['api-key'] as string) ?? process.env.AURORA_API_KEY ?? state?.apiKey;
  const roomId = (values['room-id'] as string) ?? process.env.AURORA_ROOM_ID ?? state?.roomId;
  if (!apiBase || !apiKey || !roomId) {
    console.error(
      '[activity] missing demo config — run `pnpm seed:demo` first OR pass --api-base --api-key --room-id explicitly',
    );
    process.exit(2);
  }
  return {
    apiBase,
    apiKey,
    roomId,
    viewers: Math.max(1, Math.floor(num(values.viewers, 8))),
    durationSeconds: Math.max(10, Math.floor(num(values.duration, 90))),
    chatPerMinute: Math.max(0, num(values['chat-per-min'], 20)),
    reactionsPerMinute: Math.max(0, num(values['reactions-per-min'], 90)),
    hostIdentity: (values['host-identity'] as string) ?? 'host',
    modProb: Math.min(1, Math.max(0, num(values['mod-prob'], 0.05))),
  };
}

interface JoinTokenPayload {
  embedToken: string;
  livekitUrl: string;
  livekitToken: string;
  roomId: string;
  sessionId: string;
  identity: string;
  role: string;
  embedExpiresIn: number;
}

async function mintJoin(
  cli: Cli,
  identity: string,
  role: 'host' | 'viewer' | 'moderator',
): Promise<JoinTokenPayload> {
  const r = await fetch(`${cli.apiBase}/v1/rooms/${cli.roomId}/join-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': cli.apiKey },
    body: JSON.stringify({ identity, role, ttlSeconds: 300 }),
  });
  if (!r.ok) throw new Error(`join-token ${identity}: ${r.status} ${await r.text()}`);
  return (await r.json()) as JoinTokenPayload;
}

interface SimClient {
  identity: string;
  socket: Socket;
}

async function connectClient(
  cli: Cli,
  jt: JoinTokenPayload,
  identity: string,
  role: 'host' | 'viewer' | 'moderator',
): Promise<SimClient> {
  const url = `${cli.apiBase.replace(/^http/, 'ws')}/realtime`;
  const socket = io(url, {
    transports: ['websocket'],
    auth: { token: jt.embedToken, roomId: jt.roomId, sessionId: jt.sessionId, identity, role },
    reconnection: true,
    reconnectionAttempts: 5,
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (err: Error) => reject(err));
    setTimeout(() => reject(new Error('connect_timeout')), 8000);
  });
  return { identity, socket };
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

function chatBody(name: string): string {
  return pick(CHAT_LINES).replaceAll('{name}', name);
}

function clientMessageId(): string {
  return `sim-${Date.now()}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

async function main(): Promise<void> {
  const cli = parseCli();
  console.log(
    `[activity] room=${cli.roomId} viewers=${cli.viewers} duration=${cli.durationSeconds}s ` +
      `chat=${cli.chatPerMinute}/min reactions=${cli.reactionsPerMinute}/min`,
  );

  const hostJt = await mintJoin(cli, cli.hostIdentity, 'host');
  const host = await connectClient(cli, hostJt, cli.hostIdentity, 'host');

  const viewers: SimClient[] = [];
  for (let i = 0; i < cli.viewers; i++) {
    const name = `${pick(FIRST_NAMES)}-${(i + 1).toString().padStart(2, '0')}`;
    try {
      const jt = await mintJoin(cli, name, 'viewer');
      viewers.push(await connectClient(cli, jt, name, 'viewer'));
    } catch (err) {
      console.warn(`[activity] connect ${name}: ${(err as Error).message}`);
    }
  }
  console.log(`[activity] connected ${viewers.length}/${cli.viewers} viewers`);

  const stopAt = Date.now() + cli.durationSeconds * 1000;
  const chatInterval = cli.chatPerMinute > 0 ? 60_000 / cli.chatPerMinute : 0;
  const reactionInterval = cli.reactionsPerMinute > 0 ? 60_000 / cli.reactionsPerMinute : 0;

  const chatTimer = chatInterval
    ? setInterval(() => {
        if (Date.now() >= stopAt || viewers.length === 0) return;
        const c = pick(viewers);
        c.socket.emit('chat:send', {
          body: chatBody(c.identity),
          clientMessageId: clientMessageId(),
        });
      }, chatInterval)
    : null;

  const reactionTimer = reactionInterval
    ? setInterval(() => {
        if (Date.now() >= stopAt || viewers.length === 0) return;
        const c = pick(viewers);
        c.socket.emit('reaction:send', { kind: pick(REACTION_KINDS) });
      }, reactionInterval)
    : null;

  let lastChatId: string | null = null;
  host.socket.on('chat:new', (msg: { id: string }) => {
    lastChatId = msg.id;
  });
  const modTimer = setInterval(() => {
    if (Date.now() >= stopAt || !lastChatId) return;
    if (Math.random() < cli.modProb) {
      host.socket.emit('mod:hide-message', { messageId: lastChatId });
      lastChatId = null;
    }
  }, 5_000);

  const cleanup = (): void => {
    if (chatTimer) clearInterval(chatTimer);
    if (reactionTimer) clearInterval(reactionTimer);
    clearInterval(modTimer);
    for (const v of viewers) v.socket.close();
    host.socket.close();
  };

  await new Promise<void>((resolve) => {
    process.on('SIGINT', () => {
      console.log('\n[activity] interrupt — disconnecting');
      cleanup();
      resolve();
    });
    setTimeout(() => {
      console.log('[activity] duration elapsed — disconnecting');
      cleanup();
      resolve();
    }, cli.durationSeconds * 1000).unref();
  });
}

main().catch((err) => {
  console.error('[activity] failed:', err);
  process.exit(1);
});
