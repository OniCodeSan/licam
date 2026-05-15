## What this changes

<!-- One paragraph. Use the same plain-English tone as the runtime changelog. -->

## Why

<!-- Operational reason or workload behind the change. -->

## Type

- [ ] Bug fix
- [ ] Feature
- [ ] Hardening / observability
- [ ] Docs
- [ ] Refactor (no behavior change)
- [ ] Chore (tooling, deps, CI)

## Verify

- [ ] `pnpm verify` is green
- [ ] If the change touches the runtime, `make verify-phase8` passes
- [ ] New env vars are documented in `.env.example` AND `packages/shared/src/env.ts`
- [ ] Wire-contract changes (events, endpoints, postMessage) are additive — or migration noted in `docs/runtime-changelog.md`
- [ ] If recovery / operational behaviour changed, `docs/portal/recovery.md` or `docs/portal/public-demo.md` updated

## What I left out (and why)

<!-- Adjacent things I noticed but didn't fix. Avoids scope creep. -->

## Screenshots / pastes (optional)

<!-- For UI changes or operational-output changes only. -->
