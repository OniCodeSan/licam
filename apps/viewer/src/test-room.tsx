/**
 * Aurora Realtime — operator test page.
 *
 * This is intentionally NOT a polished viewer UI. It's a debug surface that
 * lets us drive the full join/leave lifecycle by hand and watch every state
 * transition + event. The "real" viewer ships in a later phase.
 *
 * Usage:
 *   1. Backend mints a join token via POST /v1/rooms/:id/join-token.
 *   2. Paste the JSON response into the form below (or pre-fill via URL
 *      query: ?embedToken=…&livekitUrl=…&livekitToken=…&roomId=…).
 *   3. Press "Connect". Page connects to /realtime AND the LiveKit room.
 *   4. Press "Disconnect" to verify clean teardown.
 */
import { Room, RoomEvent, type RemoteParticipant, type Participant } from 'livekit-client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

interface JoinPayload {
  embedToken: string;
  livekitUrl: string;
  livekitToken: string;
  roomId: string;
  apiBase: string;
}

interface LogLine {
  ts: string;
  source: 'ws' | 'lk' | 'app';
  level: 'info' | 'warn' | 'error';
  message: string;
  data?: unknown;
}

type ConnState = 'idle' | 'connecting' | 'connected' | 'disconnecting' | 'disconnected' | 'error';

const HEARTBEAT_DEFAULT_MS = 15_000;

export function TestRoom() {
  const [form, setForm] = useState<JoinPayload>(() => readFormFromQuery());
  const [wsState, setWsState] = useState<ConnState>('idle');
  const [lkState, setLkState] = useState<ConnState>('idle');
  const [logs, setLogs] = useState<LogLine[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const roomRef = useRef<Room | null>(null);
  const heartbeatRef = useRef<number | null>(null);

  const log = useMemo(() => {
    return (line: Omit<LogLine, 'ts'>) =>
      setLogs((cur) => [{ ts: new Date().toISOString(), ...line }, ...cur].slice(0, 200));
  }, []);

  useEffect(
    () => () => {
      // best-effort cleanup if the component unmounts mid-connection
      void disconnect(socketRef, roomRef, heartbeatRef);
    },
    [],
  );

  async function connect() {
    if (!form.embedToken || !form.livekitToken || !form.livekitUrl || !form.roomId) {
      log({ source: 'app', level: 'error', message: 'all fields required' });
      return;
    }
    setWsState('connecting');
    setLkState('connecting');

    // ---- Aurora WS ----
    const wsBase = form.apiBase || window.location.origin.replace('viewer', 'api');
    const socket = io(`${wsBase}/realtime`, {
      transports: ['websocket'],
      auth: { token: form.embedToken, roomId: form.roomId },
      reconnection: false,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setWsState('connected');
      log({ source: 'ws', level: 'info', message: 'socket connected', data: { id: socket.id } });
    });
    socket.on('connected', (payload: { sessionId: string; heartbeatMs?: number }) => {
      log({ source: 'ws', level: 'info', message: 'connected ack', data: payload });
      const interval = payload.heartbeatMs ?? HEARTBEAT_DEFAULT_MS;
      heartbeatRef.current = window.setInterval(() => socket.emit('presence:heartbeat'), interval);
    });
    socket.on('participant:joined', (p: unknown) => {
      log({ source: 'ws', level: 'info', message: 'participant:joined', data: p });
    });
    socket.on('participant:left', (p: unknown) => {
      log({ source: 'ws', level: 'info', message: 'participant:left', data: p });
    });
    socket.on('connect_error', (err: Error) => {
      setWsState('error');
      log({ source: 'ws', level: 'error', message: 'connect_error', data: { error: err.message } });
    });
    socket.on('disconnect', (reason: string) => {
      setWsState('disconnected');
      log({ source: 'ws', level: 'warn', message: 'disconnect', data: { reason } });
      if (heartbeatRef.current) {
        clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
    });

    // ---- LiveKit ----
    const room = new Room();
    roomRef.current = room;

    room.on(RoomEvent.Connected, () => {
      setLkState('connected');
      log({ source: 'lk', level: 'info', message: 'room connected' });
    });
    room.on(RoomEvent.Disconnected, (reason) => {
      setLkState('disconnected');
      log({ source: 'lk', level: 'warn', message: 'room disconnected', data: { reason } });
    });
    room.on(RoomEvent.ParticipantConnected, (p: RemoteParticipant) => {
      log({
        source: 'lk',
        level: 'info',
        message: 'remote joined',
        data: { identity: p.identity },
      });
    });
    room.on(RoomEvent.ParticipantDisconnected, (p: Participant) => {
      log({ source: 'lk', level: 'info', message: 'remote left', data: { identity: p.identity } });
    });
    room.on(RoomEvent.ConnectionStateChanged, (s) => {
      log({ source: 'lk', level: 'info', message: `connection_state=${s}` });
    });

    try {
      await room.connect(form.livekitUrl, form.livekitToken, { autoSubscribe: true });
    } catch (err) {
      setLkState('error');
      log({
        source: 'lk',
        level: 'error',
        message: 'livekit connect failed',
        data: { error: (err as Error).message },
      });
    }
  }

  async function leave() {
    setWsState('disconnecting');
    setLkState('disconnecting');
    await disconnect(socketRef, roomRef, heartbeatRef);
    setWsState('disconnected');
    setLkState('disconnected');
    log({ source: 'app', level: 'info', message: 'leave complete' });
  }

  return (
    <main>
      <h1 style={{ marginTop: 0 }}>Aurora Realtime — Viewer Test</h1>
      <p style={{ opacity: 0.7 }}>
        Operator-grade page for end-to-end room join validation. Mint a join token via{' '}
        <code>POST /v1/rooms/:id/join-token</code> and paste the response below.
      </p>

      <fieldset style={{ border: '1px solid #2a2a3a', padding: 16, marginBottom: 16 }}>
        <legend style={{ padding: '0 8px' }}>Join payload</legend>
        {(['apiBase', 'roomId', 'embedToken', 'livekitUrl', 'livekitToken'] as const).map((k) => (
          <div key={k} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <label style={{ minWidth: 130, opacity: 0.7 }}>{k}</label>
            <input
              style={{
                flex: 1,
                background: '#13131a',
                color: '#e6e6f0',
                border: '1px solid #2a2a3a',
                padding: 6,
                fontFamily: 'inherit',
                fontSize: 12,
              }}
              value={form[k]}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            />
          </div>
        ))}
      </fieldset>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button
          onClick={() => void connect()}
          disabled={wsState === 'connecting' || wsState === 'connected'}
        >
          Connect
        </button>
        <button
          onClick={() => void leave()}
          disabled={wsState === 'idle' || wsState === 'disconnected'}
        >
          Disconnect
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        <StateCard label="Aurora WS" state={wsState} />
        <StateCard label="LiveKit Room" state={lkState} />
      </div>

      <h3>Event log</h3>
      <div
        style={{
          background: '#13131a',
          border: '1px solid #2a2a3a',
          padding: 12,
          maxHeight: 400,
          overflow: 'auto',
        }}
      >
        {logs.length === 0 && <em style={{ opacity: 0.5 }}>No events yet — press Connect.</em>}
        {logs.map((l, i) => (
          <div key={i} style={{ borderBottom: '1px solid #1d1d28', padding: '4px 0' }}>
            <span style={{ opacity: 0.5 }}>{l.ts.slice(11, 19)}</span>{' '}
            <span style={sourceColor(l.source)}>[{l.source}]</span>{' '}
            <span style={levelColor(l.level)}>{l.level}</span> <span>{l.message}</span>
            {l.data ? (
              <pre style={{ margin: '4px 0 0 24px', opacity: 0.65 }}>
                {JSON.stringify(l.data, null, 2)}
              </pre>
            ) : null}
          </div>
        ))}
      </div>
    </main>
  );
}

function StateCard({ label, state }: { label: string; state: ConnState }) {
  return (
    <div style={{ background: '#13131a', border: '1px solid #2a2a3a', padding: 12 }}>
      <div style={{ opacity: 0.6, fontSize: 11 }}>{label}</div>
      <div style={{ fontSize: 18, marginTop: 4 }}>{state}</div>
    </div>
  );
}

function sourceColor(src: LogLine['source']) {
  return { color: src === 'lk' ? '#9be3ff' : src === 'ws' ? '#ffd29b' : '#bfb6ff' };
}
function levelColor(lvl: LogLine['level']) {
  return { color: lvl === 'error' ? '#ff8b8b' : lvl === 'warn' ? '#ffd16e' : '#7ce29c' };
}

function readFormFromQuery(): JoinPayload {
  const params = new URLSearchParams(window.location.search);
  return {
    embedToken: params.get('embedToken') ?? '',
    livekitUrl: params.get('livekitUrl') ?? '',
    livekitToken: params.get('livekitToken') ?? '',
    roomId: params.get('roomId') ?? '',
    apiBase: params.get('apiBase') ?? '',
  };
}

async function disconnect(
  socketRef: React.MutableRefObject<Socket | null>,
  roomRef: React.MutableRefObject<Room | null>,
  heartbeatRef: React.MutableRefObject<number | null>,
) {
  if (heartbeatRef.current) {
    clearInterval(heartbeatRef.current);
    heartbeatRef.current = null;
  }
  if (roomRef.current) {
    try {
      await roomRef.current.disconnect();
    } catch {
      /* ignore */
    }
    roomRef.current = null;
  }
  if (socketRef.current) {
    socketRef.current.disconnect();
    socketRef.current = null;
  }
}
