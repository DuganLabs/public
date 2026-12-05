# ADR 0015 — Per-app boards and briefs, TPM/SEM lanes, meshq as the claim queue

- Status: Accepted
- Date: 2026-12-05

## Context

Work needed a visible plan per app and a separate execution queue that agents can claim without colliding.

## Decision

Each app has a markdown kanban at `apps/<app>/pm/BOARD.md` and feature briefs under `pm/briefs/`. The root `BOARD.md` is a generated rollup; cross-app epics live in `pm/EPICS.md`. TPM owns Backlog and Ready (briefs and priorities). SEM owns In Progress, Review, and Done. meshq stays the claim queue, with `TASKS.md` pointing at it: boards are the plan, meshq is execution. The recorded reason for keeping meshq is that its atomic claims and leases are already used by Hermes, OpenClaw, and Antigravity.

## Consequences

- Agents read and update the boards for plan state, and claim execution work through meshq rather than inventing a second queue.
- The `/pm` board on `private.<domain>` and `libs/pm` enforce the TPM/SEM split in the lifecycle FSM.

## Links

- [PR #91](https://github.com/DuganLabs/public/pull/91), [PR #96](https://github.com/DuganLabs/public/pull/96), [PR #103](https://github.com/DuganLabs/public/pull/103)
- Chief log, 2026-12-05 ~2:15 PM PT
- `docs/agentic/pm.md`
