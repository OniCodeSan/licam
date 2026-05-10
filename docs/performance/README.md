# Performance + memory

Two questions this section answers:

1. _How much can a single Licam node handle?_ → see [`runtime-limits.md`](runtime-limits.md)
2. _How do I size for my workload?_ → see [`sizing.md`](sizing.md)

Benchmarks live in [`benchmarks/`](benchmarks/) — one file per run, dated, with the host spec captured. Don't read the absolute numbers as authoritative; read the **ratios** between scenarios on the same host.

## How to run

```sh
# 1. Boot the stack
make up
pnpm seed:demo

# 2. Pick a scenario from apps/loadtest
pnpm --filter @aurora/loadtest dev -- \
  --scenario=steady --concurrency=200 --duration=60

# scenarios available: steady, storm, fanout, mixed, endurance
```

The harness writes a JSON summary to stdout. Append it to a markdown report in `benchmarks/` so future runs can be compared.

## How to read

A benchmark file looks like:

```md
# 2026-05-10 — fanout 1k events × 5 endpoints

Host: MacBook Pro M3 Pro · 18 GB · macOS 14.6 · Docker Desktop 4.32
Stack: Phase 8 (commit 9430822) · all defaults

Scenario: fanout
events emitted: 1,000
endpoints: 5
duration: 58.3s
p50 delivery: 142ms
p95 delivery: 1.1s
p99 delivery: 3.4s
failures: 0
```

The host spec line + the stack commit are non-negotiable. Without them, the numbers are noise.

## What we deliberately don't measure here

- LiveKit media throughput — out of scope for the Licam runtime
- Cold-start time of the bootstrap container — covered by Phase 6 readiness checks
- Recording transcoding speed — handled by LiveKit egress
- Marketing-friendly "max users" claims without a workload definition

## Chaos vs. performance

These are different harnesses, on purpose:

| Harness               | Asks                                     |
| --------------------- | ---------------------------------------- |
| `apps/loadtest`       | "How fast does it go on the happy path?" |
| `apps/loadtest-chaos` | "Does it survive when something breaks?" |

A run of one tells you nothing about the other. Both belong in `make verify-phase8`.
