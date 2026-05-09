import { AuroraProvider, RealtimeRoom, useChat, usePresence } from '@aurora/sdk-react';
import type { TokenBundle, TokenProvider } from '@aurora/sdk-js';
import { useMemo, useState } from 'react';
import { mintToken } from './mintToken';

const BACKEND = import.meta.env.VITE_BACKEND_BASE ?? 'http://localhost:8080';
const AURORA = import.meta.env.VITE_AURORA_API_BASE ?? 'http://localhost:3000';

export default function App(): JSX.Element {
  const [roomId, setRoomId] = useState('');
  if (!roomId) return <Form onJoin={setRoomId} />;
  return <RoomView roomId={roomId} />;
}

function Form({ onJoin }: { onJoin: (id: string) => void }): JSX.Element {
  const [value, setValue] = useState('');
  return (
    <main style={{ maxWidth: 480, margin: '40px auto', fontFamily: 'system-ui' }}>
      <h1>Aurora — React starter</h1>
      <p>Pass a room id to join. The token is minted server-side via your backend.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onJoin(value.trim());
        }}
      >
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Room UUID"
          style={{ width: '100%', padding: 8, fontSize: 14 }}
        />
        <button type="submit" style={{ marginTop: 8 }}>
          Join
        </button>
      </form>
    </main>
  );
}

function RoomView({ roomId }: { roomId: string }): JSX.Element {
  // The TokenProvider wraps mintToken so the SDK can refresh on its own.
  const tokenProvider: TokenProvider = useMemo(
    () => async (): Promise<TokenBundle> => {
      const jt = await mintToken(BACKEND, roomId);
      return {
        embedToken: jt.embedToken,
        embedExpiresAtMs: Date.now() + jt.embedExpiresIn * 1000,
        livekitUrl: jt.livekitUrl,
        livekitToken: jt.livekitToken,
        livekitRoom: jt.livekitRoom,
      };
    },
    [roomId],
  );

  return (
    <AuroraProvider apiBase={AURORA}>
      <RealtimeRoom roomId={roomId} tokenProvider={tokenProvider} autoConnect>
        <main style={{ maxWidth: 720, margin: '40px auto', fontFamily: 'system-ui' }}>
          <h1>Room {roomId.slice(0, 8)}…</h1>
          <Presence />
          <Chat />
        </main>
      </RealtimeRoom>
    </AuroraProvider>
  );
}

function Presence(): JSX.Element {
  const presence = usePresence();
  return (
    <p>
      <strong>{presence.length}</strong> connected
    </p>
  );
}

function Chat(): JSX.Element {
  const { messages, sendMessage } = useChat();
  const [body, setBody] = useState('');
  return (
    <section>
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {messages.map((m) => (
          <li key={m.id} style={{ padding: '4px 0' }}>
            <strong>{m.identity}</strong>: {m.body}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!body.trim()) return;
          void sendMessage(body);
          setBody('');
        }}
      >
        <input value={body} onChange={(e) => setBody(e.target.value)} style={{ width: '100%' }} />
      </form>
    </section>
  );
}
