/**
 * Local webhook inspector.
 *
 * Stands up a tiny HTTP server that:
 *   - accepts any POST as a webhook delivery (saves it to memory)
 *   - serves a small HTML UI at /  showing recent deliveries
 *   - exposes /events (Server-Sent Events) for live updates
 *   - verifies the Aurora-Signature header against the shared secret if
 *     `AURORA_WEBHOOK_SECRET` is set, surfacing valid/invalid in the UI
 *
 * Quick start:
 *   pnpm --filter @aurora/devbox inspector
 *   # in Aurora:
 *   curl -X POST http://localhost:3000/v1/projects/$PROJECT/webhooks \\
 *     -H "X-API-Key: $AK" -H "Content-Type: application/json" \\
 *     -d '{"url":"http://host.docker.internal:4040/hook","events":["*"]}'
 *
 * On macOS docker uses `host.docker.internal`; on Linux either expose the
 * port via a host network or use `extra_hosts: host.docker.internal:host-gateway`.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

interface Delivery {
  id: number;
  receivedAt: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  parsed: unknown;
  signatureStatus: 'valid' | 'invalid' | 'absent' | 'no-secret';
}

const PORT = Number.parseInt(process.env.INSPECTOR_PORT ?? '4040', 10);
const SECRET = process.env.AURORA_WEBHOOK_SECRET ?? '';
const MAX_HISTORY = 200;

const history: Delivery[] = [];
let nextId = 1;
const sseClients = new Set<ServerResponse>();

function broadcastSse(d: Delivery): void {
  for (const r of sseClients) {
    try {
      r.write(`data: ${JSON.stringify(d)}\n\n`);
    } catch {
      sseClients.delete(r);
    }
  }
}

/**
 * Verify Stripe-style signature header `t=<unix>,v1=<hex>`.
 * Aurora signs `${timestamp}.${rawBody}` with HMAC-SHA256 over the secret.
 */
function verifySignature(rawBody: string, header: string, secret: string): boolean {
  const parts = header.split(',').reduce<Record<string, string>>((acc, p) => {
    const eq = p.indexOf('=');
    if (eq < 0) return acc;
    acc[p.slice(0, eq).trim()] = p.slice(eq + 1).trim();
    return acc;
  }, {});
  const ts = parts.t;
  const sig = parts.v1;
  if (!ts || !sig) return false;
  const expected = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  if (expected.length !== sig.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8'));
  } catch {
    return false;
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleHook(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const raw = await readBody(req);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }

  const sigHeader = (req.headers['aurora-signature'] as string | undefined) ?? '';
  let signatureStatus: Delivery['signatureStatus'];
  if (!sigHeader) signatureStatus = 'absent';
  else if (!SECRET) signatureStatus = 'no-secret';
  else signatureStatus = verifySignature(raw, sigHeader, SECRET) ? 'valid' : 'invalid';

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headers[k] = v;
    else if (Array.isArray(v)) headers[k] = v.join(', ');
  }

  const delivery: Delivery = {
    id: nextId++,
    receivedAt: new Date().toISOString(),
    method: req.method ?? 'POST',
    url: req.url ?? '/',
    headers,
    body: raw,
    parsed,
    signatureStatus,
  };
  history.unshift(delivery);
  while (history.length > MAX_HISTORY) history.pop();
  broadcastSse(delivery);

  console.log(
    `[inspector] ← ${delivery.method} ${delivery.url} ` +
      `sig=${delivery.signatureStatus} bytes=${raw.length}`,
  );

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, id: delivery.id }));
}

const indexHtml = `<!doctype html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Aurora — Webhook Inspector</title>
<style>
  :root{color-scheme:dark;--bg:#0a0a0f;--panel:#121220;--line:#23233a;--fg:#e6e6f0;--muted:#8a8aa0;--ok:#6dd29c;--warn:#ffd16e;--err:#ff8b8b;--accent:#6f7eff}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.45 ui-monospace,Menlo,monospace}
  header{padding:12px 16px;border-bottom:1px solid var(--line);background:var(--panel);display:flex;align-items:center;gap:12px}
  header h1{font-size:14px;margin:0;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
  header small{color:var(--muted)}
  main{display:grid;grid-template-columns:320px 1fr;height:calc(100vh - 49px)}
  ul{list-style:none;padding:0;margin:0;border-right:1px solid var(--line);overflow-y:auto}
  li{padding:10px 14px;border-bottom:1px solid var(--line);cursor:pointer;display:flex;flex-direction:column;gap:4px}
  li.selected{background:rgba(111,126,255,.1);border-left:3px solid var(--accent);padding-left:11px}
  li:hover{background:rgba(255,255,255,.03)}
  .row{display:flex;justify-content:space-between;align-items:center;gap:8px}
  .type{font-weight:600;color:var(--fg)}
  .ts{color:var(--muted);font-size:11px}
  .badge{font-size:10px;padding:2px 6px;border-radius:6px;text-transform:uppercase;letter-spacing:.04em}
  .badge.valid{background:rgba(109,210,156,.18);color:var(--ok)}
  .badge.invalid{background:rgba(255,139,139,.18);color:var(--err)}
  .badge.absent{background:rgba(255,209,110,.18);color:var(--warn)}
  .badge.no-secret{background:rgba(138,138,160,.18);color:var(--muted)}
  pre{margin:0;padding:16px;background:var(--bg);overflow:auto}
  .pane{overflow-y:auto;padding:14px 18px}
  .pane h2{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin:0 0 6px}
  .meta{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin-bottom:14px}
  .meta dt{color:var(--muted)}
  details{margin-bottom:10px;border:1px solid var(--line);border-radius:6px}
  details summary{padding:8px 12px;cursor:pointer;color:var(--muted);text-transform:uppercase;font-size:11px;letter-spacing:.06em}
  details[open] summary{border-bottom:1px solid var(--line);color:var(--fg)}
  .empty{padding:40px;text-align:center;color:var(--muted)}
</style>
</head><body>
<header>
  <h1>Aurora — Webhook Inspector</h1>
  <small id="status">disconnected</small>
  <small id="count" style="margin-left:auto"></small>
</header>
<main>
  <ul id="list"></ul>
  <section class="pane" id="detail"><div class="empty">Send a webhook to see it here.</div></section>
</main>
<script>
const list = document.getElementById('list');
const detail = document.getElementById('detail');
const statusEl = document.getElementById('status');
const countEl = document.getElementById('count');
let history = [];
let selectedId = null;

function eventName(d){return d?.parsed?.type || d?.parsed?.event || '(unknown event)';}
function tsLabel(iso){const d=new Date(iso);return d.toLocaleTimeString();}

function render(){
  countEl.textContent = history.length + ' deliveries';
  list.innerHTML = '';
  if(history.length===0){detail.innerHTML='<div class="empty">Send a webhook to see it here.</div>';return;}
  for(const d of history){
    const li = document.createElement('li');
    if(d.id===selectedId)li.classList.add('selected');
    li.innerHTML = '<div class="row"><span class="type"></span><span class="badge ' + d.signatureStatus + '">' + d.signatureStatus + '</span></div><div class="ts"></div>';
    li.querySelector('.type').textContent = eventName(d);
    li.querySelector('.ts').textContent = tsLabel(d.receivedAt);
    li.onclick = () => { selectedId = d.id; render(); };
    list.appendChild(li);
  }
  const sel = history.find(x => x.id === selectedId) || history[0];
  selectedId = sel.id;
  renderDetail(sel);
}
function renderDetail(d){
  const headers = Object.entries(d.headers).map(([k,v]) => '  ' + k + ': ' + v).join('\\n');
  let body;
  try { body = JSON.stringify(d.parsed, null, 2); } catch { body = d.body; }
  detail.innerHTML = ''
    + '<dl class="meta">'
    + '<dt>received</dt><dd>' + d.receivedAt + '</dd>'
    + '<dt>signature</dt><dd><span class="badge ' + d.signatureStatus + '">' + d.signatureStatus + '</span></dd>'
    + '<dt>method</dt><dd>' + d.method + '</dd>'
    + '<dt>path</dt><dd>' + d.url + '</dd>'
    + '</dl>'
    + '<details open><summary>Body</summary><pre></pre></details>'
    + '<details><summary>Headers</summary><pre></pre></details>';
  detail.querySelectorAll('pre')[0].textContent = body;
  detail.querySelectorAll('pre')[1].textContent = headers;
}

fetch('/api/history').then(r => r.json()).then(rows => { history = rows; render(); });

const es = new EventSource('/events');
es.onopen = () => { statusEl.textContent = 'connected'; statusEl.style.color = 'var(--ok)'; };
es.onerror = () => { statusEl.textContent = 'reconnecting…'; statusEl.style.color = 'var(--warn)'; };
es.onmessage = (m) => {
  try { const d = JSON.parse(m.data); history.unshift(d); if(history.length>200)history.pop(); render(); } catch {}
};
</script></body></html>`;

const server = createServer(async (req, res) => {
  try {
    const url = req.url ?? '/';
    if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
      return;
    }
    if (req.method === 'GET' && url === '/api/history') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(history));
      return;
    }
    if (req.method === 'GET' && url === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write('\n');
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }
    if (req.method === 'POST') {
      await handleHook(req, res);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'server_error', message: (err as Error).message }));
  }
});

server.listen(PORT, () => {
  console.log(`[inspector] listening on http://localhost:${PORT}`);
  console.log(`[inspector] secret: ${SECRET ? 'set (signatures will be verified)' : 'unset'}`);
});

const shutdown = (sig: string): void => {
  console.log(`[inspector] ${sig} — closing`);
  for (const r of sseClients) r.end();
  server.close(() => process.exit(0));
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
