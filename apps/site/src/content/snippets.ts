/**
 * Real, paste-ready snippets used in the EmbedFirst section. Lifted from
 * the integration starter kits in /integrations so they stay in sync.
 */
export interface Snippet {
  key: string;
  label: string;
  filename: string;
  lang: 'sh' | 'ts' | 'tsx' | 'html';
  code: string;
}

export const SNIPPETS: Snippet[] = [
  {
    key: 'react',
    label: 'React',
    filename: 'App.tsx',
    lang: 'tsx',
    code: `import { AuroraProvider, RealtimeRoom, useChat } from '@aurora/sdk-react';

export default function App() {
  return (
    <AuroraProvider apiBase="https://api.licam.io">
      <RealtimeRoom roomId={ROOM_ID} tokenProvider={mintFromBackend} autoConnect>
        <Chat />
      </RealtimeRoom>
    </AuroraProvider>
  );
}

function Chat() {
  const { messages, sendMessage } = useChat();
  return (
    <ul>
      {messages.map((m) => (
        <li key={m.id}>{m.identity}: {m.body}</li>
      ))}
    </ul>
  );
}`,
  },
  {
    key: 'next',
    label: 'Next.js',
    filename: 'app/api/aurora/join/route.ts',
    lang: 'ts',
    code: `import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const { roomId, identity = 'guest' } = await req.json();
  const r = await fetch(\`\${process.env.LICAM_API_BASE}/v1/rooms/\${roomId}/join-token\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': process.env.LICAM_API_KEY! },
    body: JSON.stringify({ identity, role: 'viewer', ttlSeconds: 300 }),
    cache: 'no-store',
  });
  return NextResponse.json(await r.json(), { status: r.status });
}`,
  },
  {
    key: 'express',
    label: 'Express',
    filename: 'server.mjs',
    lang: 'ts',
    code: `import express from 'express';
const app = express();
app.use(express.json());

app.post('/api/aurora/join', async (req, res) => {
  const { roomId, identity = 'guest' } = req.body ?? {};
  const r = await fetch(\`\${process.env.LICAM_API_BASE}/v1/rooms/\${roomId}/join-token\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': process.env.LICAM_API_KEY },
    body: JSON.stringify({ identity, role: 'viewer', ttlSeconds: 300 }),
  });
  res.status(r.status).send(await r.text());
});

app.listen(8080);`,
  },
  {
    key: 'html',
    label: 'HTML',
    filename: 'index.html',
    lang: 'html',
    code: `<iframe
  src="https://embed.licam.io/?apiBase=https://api.licam.io&roomId=ROOM&embedToken=TOKEN&expiresAtMs=…"
  allow="autoplay; clipboard-read"
  style="width:100%;aspect-ratio:16/9;border:0;border-radius:8px"
></iframe>`,
  },
  {
    key: 'curl',
    label: 'curl',
    filename: 'mint-token.sh',
    lang: 'sh',
    code: `# Mint an embed token from your backend (server-side ONLY):
$ curl -X POST 'https://api.licam.io/v1/rooms/ROOM/join-token' \\
    -H 'X-API-Key: ak_live_…' \\
    -H 'Content-Type: application/json' \\
    -d '{"identity":"alice","role":"viewer","ttlSeconds":300}'`,
  },
];
