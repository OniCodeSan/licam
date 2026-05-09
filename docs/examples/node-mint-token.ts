/**
 * Aurora Realtime — minimal Node.js mint-token example.
 *
 * This is what your customer-facing backend looks like. The server-side
 * API key (ak_live_…) NEVER touches the browser. Frontends call your
 * backend; your backend calls Aurora.
 *
 * Run:
 *   AURORA_API_BASE=http://localhost:3000 \
 *   AURORA_API_KEY=ak_live_… \
 *   AURORA_ROOM_ID=… \
 *   tsx docs/examples/node-mint-token.ts alice host
 */
const apiBase = process.env.AURORA_API_BASE ?? 'http://localhost:3000';
const apiKey = process.env.AURORA_API_KEY;
const roomId = process.env.AURORA_ROOM_ID;
const identity = process.argv[2] ?? 'alice';
const role = (process.argv[3] as 'host' | 'co_host' | 'viewer' | 'moderator') ?? 'viewer';

if (!apiKey || !roomId) {
  console.error('Set AURORA_API_KEY and AURORA_ROOM_ID env vars.');
  process.exit(1);
}

const r = await fetch(`${apiBase}/v1/rooms/${roomId}/join-token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
  body: JSON.stringify({ identity, role, ttlSeconds: 300 }),
});
if (!r.ok) {
  console.error('mint failed:', r.status, await r.text());
  process.exit(1);
}
const data = await r.json();

console.log(JSON.stringify(data, null, 2));
console.log('\nViewer URL:');
const url = new URL('http://localhost:5174/');
url.searchParams.set('apiBase', apiBase);
url.searchParams.set('roomId', data.roomId);
url.searchParams.set('embedToken', data.embedToken);
url.searchParams.set('livekitUrl', data.livekitUrl);
url.searchParams.set('livekitToken', data.livekitToken);
console.log(url.toString());
