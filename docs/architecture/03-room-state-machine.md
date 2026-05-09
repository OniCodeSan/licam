# Room State Machine

Rooms are the primary unit of access control and lifecycle. Status transitions are explicit and auditable.

## States

```
            ┌────────┐
            │ draft  │  initial state on creation
            └───┬────┘
                │ schedule()
                ▼
          ┌───────────┐
          │ scheduled │  scheduled_at in the future
          └───┬───────┘
              │ live_started webhook from LiveKit
              ▼
          ┌────────┐
   ┌──────│  live  │──────┐
   │ end()│        │ error
   │      └────────┘
   ▼                      ▼
┌───────┐            ┌────────┐
│ ended │            │ ended  │
└───┬───┘            └───┬────┘
    │ archive()          │ archive()
    ▼                    ▼
┌──────────┐         ┌──────────┐
│ archived │         │ archived │
└──────────┘         └──────────┘
```

## Allowed transitions

| From        | To          | Triggered by                                                                 | Side effects                                                             |
| ----------- | ----------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `draft`     | `scheduled` | `PATCH /v1/rooms/:id` with `scheduled_at`                                    | `room.updated` event                                                     |
| `draft`     | `live`      | `POST /v1/live/:id/start`                                                    | LiveKit room created · `live_sessions` row · `live.started` event        |
| `scheduled` | `live`      | First `live_started` webhook from LiveKit                                    | Same as above                                                            |
| `live`      | `ended`     | Last participant leaves OR `POST /…/stop` OR LiveKit `room_finished` webhook | `live_sessions.ended_at` set · `live.ended` event · recordings finalized |
| `ended`     | `archived`  | `POST /v1/rooms/:id/archive`                                                 | Room hidden from listings; chat/recordings remain                        |
| any         | (delete)    | `DELETE /v1/rooms/:id` (soft only)                                           | Cascades to live_sessions / chat_messages / etc.                         |

Backwards transitions (e.g. `ended → live`) are NOT permitted. Resuming a room means starting a new `live_session` under the same `rooms.id`.

## Visibility × state

`visibility` and `status` are orthogonal. A `private` room can be in any status. `access_rules` JSON gates token mint per-call (premium gating, geo blocks, age verification).

## Concurrency

Status mutations use a single UPDATE with a WHERE clause on the prior status:

```sql
UPDATE core.rooms
   SET status = 'live'
 WHERE id = $1
   AND status IN ('draft', 'scheduled');
```

Returning zero rows indicates a concurrent transition (the caller must re-read and reconcile).

## Failure modes

| Scenario                            | Behavior                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| LiveKit `room_started` webhook lost | Reconciliation worker compares LK API state hourly.                                       |
| Two `start` requests race           | Postgres row-level lock + status precondition keeps the room in a single `live_sessions`. |
| `end` requested while not live      | 409 Conflict; nothing mutates.                                                            |
| Client never sends `end`            | LiveKit room times out; webhook drives `ended`.                                           |
