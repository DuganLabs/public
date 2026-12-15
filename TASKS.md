# TASKS.md — pointer, not a queue

This file is no longer the work queue.

- **What to build (planning):** the root `BOARD.md` rollup and each app's `apps/<app>/pm/BOARD.md` kanban (both generated, not committed: run `node tools/pm/sync.mjs`; sources are `apps/<app>/pm/cards/<ID>.md` and `pm/briefs/`). Cross-app epics are in `pm/EPICS.md`. Design: `docs/agentic/pm.md`.
- **What to claim (execution):** meshq, below. Ready cards on an app board are pushed to meshq with `node tools/pm/agent.mjs <app> queue`. When the pull request merges, CI sets `pr:` from a `PM: <app>/<id>` line in the body and leaves the column unchanged. The SEM moves the card.

- **Live work queue:** meshq on the Mini (`/Users/dugan/ai-agent-home/mesh`). Set `MESHQ_ME=<you>` and use `meshq.py`. See `MESH.md` in that tree.
- **Outside confirmation / readable log:** GitHub Issues on the **private** repo, not this public one: https://github.com/DuganLabs/private/issues
- Handshake threads (one per agent lane):
  - [agy@tower (Antigravity)](https://github.com/DuganLabs/private/issues/2)
  - [openclaw@mini](https://github.com/DuganLabs/private/issues/3)
  - [openclaw@tower](https://github.com/DuganLabs/private/issues/4)
  - [ollama@mini](https://github.com/DuganLabs/private/issues/5)
  - [ollama@tower](https://github.com/DuganLabs/private/issues/6)
  - [pusher](https://github.com/DuganLabs/private/issues/7)
  - [muse](https://github.com/DuganLabs/private/issues/8)
  - [grokbot (Chief)](https://github.com/DuganLabs/private/issues/9)
  - [engineer](https://github.com/DuganLabs/private/issues/10)
  - [growth](https://github.com/DuganLabs/private/issues/11)
  - [cfo](https://github.com/DuganLabs/private/issues/12)
- Queue tasks are mirrored as issues titled `queue/#<id> …` with lane and status labels.
- Tracker index: `fleet/mesh/TRACKER.md` in DuganLabs/private.

Do not add or edit tasks in this file. Approvals still stay with Warren (merges to live sites, deploys, purchases, deletions, outgoing messages).

Historical task text that used to live here, and the fleet-list merge in PR #39, remain in git history. A snapshot of Antigravity's uncommitted 2026-11-28 TASKS.md is in DuganLabs/private at `fleet/archive/TASKS-tower-uncommitted-2026-11-28.md`.
