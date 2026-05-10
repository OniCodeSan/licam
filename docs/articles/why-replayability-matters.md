# Why replayability matters

Most realtime systems treat the network as ephemeral. A message arrives, fans out, and is gone. If a downstream consumer was offline, it missed it. If the consumer crashed mid-handle, it's anyone's guess what happened.

Licam doesn't do that. Every important state change is an immutable row in `events.event_log` first, and a broadcast second. Replay isn't a recovery feature bolted on later — it's the only way the system works.

## The three things replay buys you

### 1. Honest debugging

When a customer says "the webhook for `recording.completed` never fired," the answer isn't a guess. Look up the event by id, see when it was published, see which delivery rows were created, see why each one is in `pending` / `success` / `dlq`. Replay the event, watch the same flow execute again, compare.

Without an event log, you'd be reading logs and inferring. With one, you're reading data.

### 2. Risk-free shipping

When a worker bug ate 200 webhook deliveries, you fix the bug and replay the 200 events. The unique constraint on `event_id` means endpoints that already saw the event get a no-op; endpoints that didn't see it get the delivery they were supposed to get.

Compare that to "we'll write a one-off script to reach into Postgres + queue + Redis and reconstruct the right state." We've all written that script. It's how Saturday mornings get burned.

### 3. New consumers, retroactively

Add a new analytics pipeline next quarter. It needs the last 90 days of events. With replay, you point it at the event_log and let it consume backwards. With a fire-and-forget bus, you start it now and tell ops "we'll have data in 90 days." Replay collapses that timeline to "by tomorrow morning."

## What replay is NOT

- An undo button. Replaying `viewer.joined` does not un-join then re-join the viewer. It re-publishes the event onto the bus and consumers handle it again — most idempotent, some no-op, some rebuild a projection.
- A time machine. State derived from the event log can be reconstructed; state held in Redis at a point in time cannot.
- Free. Storage costs scale with throughput. Partition the event log by month (Aurora does), and old months can be archived to S3 once the replay window expires.

## How Aurora makes it cheap

- **Append-only Postgres table**: `events.event_log` with `event_id` as a unique constraint. Inserts are O(1) and dedup is automatic.
- **Redis Streams as the bus**: `aurora:bus:domain` keeps a finite window (configurable) for live consumers. Replay re-publishes from Postgres; consumers see the same event id and dedupe.
- **Idempotent handlers everywhere**: chat (`clientMessageId`), recordings (`clientEgressId`), webhooks (`(endpoint_id, event_id)` unique). Replaying a handler is safe.

## What you lose if you skip it

You lose the ability to confidently say "we delivered everything we owed you." Customers who have integrations against your platform notice this. Engineers who debug your platform notice this. Future versions of your platform that need historical data notice this.

Replay is the cost of telling the truth about what happened. Every realtime system has to pay it eventually — Aurora pays it on day one.

---

Related: [01-event-lifecycle](../architecture/01-event-lifecycle.md), [16-admin-and-recovery](../architecture/16-admin-and-recovery.md), [17-customer-event-model](../architecture/17-customer-event-model.md).
