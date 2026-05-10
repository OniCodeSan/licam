# Operational realtime systems

The hardest part of building a realtime system isn't getting messages from A to B. It's everything that happens when something goes wrong while messages are flying.

## The realtime corner cases that kill prototypes

### Reconnects without ghosts

A client drops, reconnects with a new socket, and from the api's perspective there are now two `live_participants` rows for the same identity. If you don't handle this, presence drifts: 12 viewers in the UI, 4 actually online. Multiply over a long session and the room becomes useless to operate.

Aurora's answer: `connection_id` (the socket id) is the participant key, not `identity`. Multi-device coexistence is intentional. The reaper closes orphan rows after `participantStaleSeconds` based on Redis presence ZSET membership. You can model "displace older socket on new connection from same identity" if you want, but it's not the default — most realtime products want multi-device.

### Replay during reconnect

A client reconnects mid-session and the api needs to catch them up: room snapshot, recent chat, presence. If the snapshot is built from live state (Redis), it's missing messages that arrived between snapshot construction and reconnect handler completion. Race condition; off-by-tens-of-milliseconds bugs.

Aurora's answer: the snapshot is a Postgres read with an event-id watermark. The client receives both the snapshot and the watermark. New messages arriving during the reconnect carry their own ids; the client filters the dedup window. This is the "replay during reconnect" chaos test.

### Worker crash mid-side-effect

The webhook delivery worker pops a job, signs the body, POSTs it, and crashes between "endpoint returned 200" and "row marked success." Restart: the job is replayed (BullMQ retry). Without idempotency, the customer's endpoint receives the same delivery twice.

Aurora's answer: the delivery row is the source of truth. The worker UPDATEs `webhook_deliveries` to `success` _before_ it acks BullMQ. On replay, the api skips deliveries already marked `success`. Customer endpoints see at-most-once-after-success even when the worker dies under load.

### Redis restart mid-session

Redis is the bus + the presence store + the BullMQ backend. If it restarts, the api can't broadcast, the worker can't see new jobs, presence is forgotten. The right behavior: api stays up returning 503 on `/readyz`, queues drain when Redis returns, presence repopulates from heartbeats.

Aurora's answer: every Redis op is wrapped in a try/catch with a typed error. The client reconnects automatically. The reaper rebuilds presence on the next pass. The chaos harness verifies the api recovers within 30 seconds with a deterministic test.

### Long-running rooms

A room that's open for 24 hours generates 100k chat messages, 500k reactions, 10 recordings. Memory creeps. WebSocket FDs accumulate. The event log grows. Without bounded data structures, the api OOMs at hour 18.

Aurora's answer: chat in Postgres (paged), reactions batched + bounded retention, recordings on S3 (not memory), event log partitioned by month. The reaper sweeps stale state every 60s. Long-running tests verify steady RSS over hours.

## What "operationally mature" looks like

These are the questions a customer's ops team will ask. If you can't answer them in one sentence each, you're not operationally mature yet:

- **What happens when a worker crashes mid-job?** "Restart picks up where it left off. Idempotent on the row id."
- **How do I tell if a webhook never delivered?** "DLQ count on `/system/status`. Admin retry endpoint."
- **What's the maximum chat throughput?** "50/s per room comfortably; 200/s before Postgres CPU climbs."
- **How do I migrate to managed Postgres?** "Update DATABASE_URL. The bootstrap container handles the rest."
- **What if my message delivery fails?** "Replay the event by id. Unique constraint dedupes successful deliveries."

If your realtime system can't answer those, the customer will never trust it past pilot.

## How Aurora keeps these answers honest

Three habits, in order of importance:

1. **Chaos harness in CI.** `apps/loadtest-chaos/` runs reconnect storms, ws flaps, redis restarts on the actual stack. Regressions get caught at PR time.

2. **`/system/status` as a contract.** The dashboard, the doctor script, external monitors all consume the same JSON. Expanding it is non-breaking; removing fields requires a deprecation cycle.

3. **Remediation > error message.** Every fatal error code maps to a copy-pasteable command in `packages/shared/src/remediation.ts`. A confused operator gets a fix, not a stack trace.

---

Building a realtime feature is easy. Building one your customers can run a year from now without paging you on a Saturday is the actual product. Aurora is engineered for the second.

Related: [chaos harness](../../apps/loadtest-chaos/), [`/system/status`](../architecture/16-admin-and-recovery.md), [runtime principles](../manifesto/runtime-principles.md).
