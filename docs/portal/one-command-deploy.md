# One-command deploy

Aurora is built so a fresh machine reaches a live demo room in **one command**. No env file to fill in, no schemas to create, no buckets to provision.

## The shortest path

```sh
git clone https://github.com/OniCodeSan/licam.git aurora && cd aurora
make up
```

That's the install. What happens behind the scenes:

1. `make up` writes a `.env` from `scripts/install/presets/dev.env` if missing
2. Docker brings up postgres, redis, minio, livekit, embed, examples, inspector, dashboard
3. The **bootstrap container** runs once: schemas → migrations → bucket → plan catalog → demo workspace + project + API key + room + webhook endpoint
4. The api boots and reads the bootstrap's handoff file (`.demo.json`)
5. The dashboard's onboarding wizard auto-logs you in as the demo workspace owner

When `make up` returns, open <http://localhost:5173>. You're already logged in.

## Even shorter — curl installer

```sh
curl -fsSL https://install.aurora-engine.io | bash
```

Same flow as above, plus: pre-flight checks (Docker present, ports free), git clone, and a final wait for `/healthz` so the printed URLs are guaranteed to work.

## What you get on first boot

| URL                                   | Purpose                                   |
| ------------------------------------- | ----------------------------------------- |
| <http://localhost:5173>               | Dashboard (auto-logged-in to demo)        |
| <http://localhost:5180/>              | Reference apps (webinar, LMS, support, …) |
| <http://localhost:5175/>              | Embed iframe app                          |
| <http://localhost:4040/>              | Webhook inspector with live SSE feed      |
| <http://localhost:3000/system/status> | Subsystem health snapshot (JSON)          |
| <http://localhost:3000/admin/>        | Operator console                          |
| <http://localhost:3000/docs>          | OpenAPI documentation                     |

## Going to production

```sh
make preset NAME=production
$EDITOR .env             # replace every CHANGE_ME
make up
```

The production preset:

- forces `NODE_ENV=production`
- enables `ABORT_ON_PROD_WARN` (refuses to start on weak secrets)
- skips the demo seed (`AURORA_SKIP_SEED=true`)
- expects `AURORA_DOMAIN` to be a real DNS name → Caddy auto-issues a Let's Encrypt cert

See [22-production-hardening](../architecture/22-production-hardening.md) for the full posture.

## Troubleshooting

- `make doctor` — prints the stack state and `/system/status`
- `make reset` — full clean slate (drops volumes + `.demo.json`)
- Errors carry a `remediation` block with copy-pasteable commands
- If a port is taken, override `HTTP_PORT` or `API_PORT` in `.env`

## What's actually running underneath

Aurora ships its own bundled media engine, so you never install or configure anything separate. Internally that's LiveKit, but the user-facing surface is `<aurora-room>`, `AuroraRoom`, and `<RealtimeRoom>` — the media engine stays an implementation detail.

## Plug & play guarantees

- `make up` boots the entire stack from a fresh clone with no other commands
- Re-running `make up` is a no-op (no double-seeded data, no errors)
- The bootstrap container is idempotent on every step (schemas, migrations, bucket, demo data)
- Every fatal error code maps to a remediation block ([`packages/shared/src/remediation.ts`](../../packages/shared/src/remediation.ts))
- The dashboard health beacon flips amber within ~5s of any subsystem degrading
