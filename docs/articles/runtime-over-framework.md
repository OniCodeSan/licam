# Runtime over framework

A framework is a set of conventions you adopt. A runtime is a process you operate. Licam ships as a runtime — and that distinction shapes everything customers experience after the first commit.

## What changes when you call it a runtime

### You don't import it

You connect to it. The api is a real process with a network address. The worker is a real process subscribing to Redis Streams. The dashboard is a real React app served by nginx. Customer code talks to the runtime through HTTP, WebSocket, postMessage — never through `import`.

This rules out a lot of design tradeoffs that haunt frameworks: peer-dep version skew, "which version of @aurora/foo do I have," monorepo gymnastics. The customer's repo doesn't depend on Licam internals.

### You can run it without writing code

`make up` boots the entire system without a single line of customer code. The dashboard logs you in. The reference apps work. The SDK demo is the demo. A customer evaluating Licam doesn't read the codebase first — they boot it, click around, and decide.

A framework can't be evaluated that way. You have to write code against it before you know what it costs.

### The product is a process

Licam improvements ship as a new Docker image, not a new package version. Customers `docker compose pull` to upgrade. The migration is automatic (the bootstrap container handles schema diffs). Their integration code doesn't change unless we deliberately rev the wire contract.

Customers running Licam Cloud get the upgrade transparently. Customers self-hosting opt in by pulling the new image. Either way, the upgrade is a deployment, not a refactor.

## What we give up

- We can't ship "use it however you want" extensibility. The runtime decides how rooms work, how chat works, how recordings work. Customers don't subclass anything.
- We can't ship a 10-line "hello world" that runs in a browser tab. Licam needs a stack.
- We can't ship in someone's existing Postgres + Redis without acknowledging that those are now Licam's dependencies.

## What we gain

- A boundary. Inside the boundary, Licam controls what's true; outside, customers do whatever they want. This is a much smaller surface area to test, document, and stabilize.
- Credible operational claims. We can say "Licam survives a Redis restart" because we own the Redis client + the consumer groups + the worker. We couldn't say that as a framework.
- A simpler upgrade story. New version = new image. No "did you remember to update peer dependencies."

## When a runtime is the wrong call

A runtime is too heavy when:

- The feature can fit in an SDK (cheaper to ship as a library).
- The customer wants to mix the feature with five other libraries (a runtime can't be one of five — it'd be the only one).
- The deployment story is solved by SaaS-only.

Realtime fits the runtime shape because it has a stateful component (presence, queues, replay) that doesn't compress into an SDK. The hard parts can't be moved into the customer's process.

## What this means for new features in Licam

Three filters before a feature ships:

1. **Does it require state?** If yes, it lives in the runtime. If no, it might be SDK / dev-tooling.
2. **Is it customer-facing or operator-facing?** Customer-facing → SDK + iframe. Operator-facing → dashboard + admin API.
3. **Does it survive `make doctor`?** A new feature isn't done until it has an entry on `/system/status` or a remediation in `packages/shared/src/remediation.ts`.

Features that don't pass these filters get pushed back. That's not a slowdown; that's the runtime shape doing its job.

---

Related: [runtime-principles](../manifesto/runtime-principles.md), [why-licam-is-self-hostable](why-licam-is-self-hostable.md).
