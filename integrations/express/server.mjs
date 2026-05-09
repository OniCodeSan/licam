/**
 * Express backend that mints embed tokens and serves the static page.
 *
 * Runtime requirements:
 *   - Node 20+
 *   - AURORA_API_BASE  (e.g. https://api.aurora.io)
 *   - AURORA_API_KEY   (server-only, never sent to the browser)
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/aurora/join', async (req, res) => {
  // TODO: replace with your real auth check.
  // const session = req.session ?? null;
  // if (!session) return res.status(401).json({ error: 'unauthenticated' });

  const { roomId, identity, role } = req.body ?? {};
  if (!roomId) return res.status(400).json({ error: 'missing_roomId' });

  const apiBase = process.env.AURORA_API_BASE;
  const apiKey = process.env.AURORA_API_KEY;
  if (!apiBase || !apiKey) {
    return res.status(500).json({ error: 'aurora_not_configured' });
  }

  const r = await fetch(`${apiBase}/v1/rooms/${roomId}/join-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({
      identity: identity ?? 'guest',
      role: role ?? 'viewer',
      ttlSeconds: 300,
    }),
  });
  if (!r.ok) {
    const text = await r.text();
    return res
      .status(502)
      .json({ error: 'mint_failed', status: r.status, body: text.slice(0, 200) });
  }
  return res.json(await r.json());
});

const port = Number.parseInt(process.env.PORT ?? '8080', 10);
app.listen(port, () => {
  console.log(`[aurora-express] http://localhost:${port}`);
});
