# Product + project manager for every DuganLabs app (libs/pm)

Status: phase 1 (model, lifecycle FSM, `/pm` board on private.basenative.com, agent role packs,
runner, seeded PM files for all 11 domain apps). Phase 2 list at the end.

## Why

Every app gets a product manager (what and why) and a project manager (how and when), both as
**code** (`libs/pm`: model, FSM, UI) and as **agents** (role packs plus a runner that local models
can run). The repo is the memory, so any agent can pick up any app cold and a human can read the
same files.

## Source of truth: repo markdown

```
apps/<app>/pm/product.md      vision, personas, roadmap, specs, metrics
apps/<app>/pm/project.md      milestones, backlog (tasks)
apps/<app>/pm/pm.generated.js parsed + validated model the Worker imports (node tools/pm/sync.mjs)
```

- Agents change PM state only through PRs, which gives review, history and CI validation.
- `pnpm exec nx run pm:test` runs `tools/pm/sync.mjs --check`, which fails on invalid PM files or a stale
  `pm.generated.js`.
- D1 is a **mirror** for the UI (phase 2), never the source of truth.

### Format (round-trip safe; `libs/pm/src/model.js`)

```md
# BaseNative — product

## Vision

One paragraph.

## Personas

- **Developer**: who they are and what they need.

## Roadmap

- [accepted] R3 — Product + project board at private.basenative.com/pm
  - horizon: now
  - why: ...
```

- Item line: `- [status] ID — Title`. Props: `  - key: value`, one per line.
- ID prefixes: `R` roadmap, `S` spec, `K` metric, `M` milestone, `T` task.
- Common props: `horizon` (now|next|later), `why`, `size` (S|M|L), `roadmap`, `milestone`, `spec`
  (references are validated), `doc`, `source`, `target`, `lane` (meshq lane), `meshq` (queue id),
  `pr` (merged PR URL), `spend` (yes when it can cost money), `by`, `last` (last move, written by the runner).
- Unknown `## Sections` are kept verbatim as notes.

### Model

| Kind | Lives in | Owner role | Notes |
|---|---|---|---|
| vision, personas | product.md | product-manager | text / `- **Name**: need` |
| roadmap (R) | product.md | product-manager | horizon, why, size |
| spec (S) | product.md | product-manager | doc path, roadmap ref |
| metric (K) | product.md | product-manager | source (where the number really comes from), target |
| milestone (M) | project.md | project-manager | roadmap ref, due |
| task (T) | project.md | project-manager | roadmap, milestone, size, lane, meshq, pr |

## Lifecycle FSM (`libs/pm/src/fsm.js`)

`idea → proposed → accepted → in_progress → review → done`, plus `blocked` and `dropped`.
It has an explicit transition table (GreenPut's settled-table shape) and a pure `canTransition`.

| from | to |
|---|---|
| idea | proposed, dropped |
| proposed | accepted, idea, dropped |
| accepted | in_progress, blocked, proposed, dropped |
| in_progress | review, blocked, accepted |
| blocked | accepted, in_progress, dropped |
| review | done, in_progress |
| done | (terminal) |
| dropped | idea |

Role guards (`refusal()` returns the exact failed check, never just "no"):

- **Lanes.** The product manager accepts only roadmap, spec and metric items. The project manager
  accepts only milestones and tasks, and only *proposes* product items.
- **Money.** `spend: yes` items are accepted **only by the owner**. Agents can't commit DuganLabs
  to a charge.
- **Proof.** `done` needs a merged PR (`pr:`) or the owner. Nothing is done on a promise.
- **Adds.** New items always enter as `proposed`. An agent can't add something already accepted.

## UI: `private.<domain>/pm` (`libs/pm/src/page.js`, `handler.js`)

- It is served by `pmUpstream({ content, pm, next })`, passed as the `upstream` of the existing
  `createPrivateGate`. The passkey gate runs first and fails closed. Without an owner session,
  `/pm` and `/pm.json` return 302 to `/login`. Nothing is served on the apex.
- It is server-rendered with the shared coming-soon `layout` and tokens, so light/dark and 320px up
  match the rest of the owner area.
- The page shows vision, personas, open-work stats, the roadmap, milestones, a backlog with the
  native `<pm-filter>` web component (Open / All / per-status buttons, `aria-pressed`, live count;
  without JS everything is listed), specs and metrics.
- It sets a nonce CSP, `private, no-store` and `noindex`. `/pm.json` returns the same model for agents
  and dashboards.
- The hub at `/` gets a "Product & project" shortcut.
- Wired in phase 1: **basenative** (`apps/basenative/src/index.js`). Every other app has
  task `T1` to do the same (≈5 lines).

## Agents

Role packs: `libs/pm/agents/product-manager.md` and `project-manager.md`. They are short on purpose
so they fit local models.

Runner (`tools/pm/agent.mjs`, logic in `libs/pm/src/runner.js`, no side effects except `--write`):

```bash
node tools/pm/agent.mjs basenative status                    # deterministic: ready / blocked / review / roadmap without tasks
node tools/pm/agent.mjs basenative queue                     # accepted tasks without meshq id -> `meshq.py add` argv (JSON; not sent)
node tools/pm/agent.mjs basenative propose --role project-manager --model ollama:qwen3-coder:30b --write
node tools/pm/agent.mjs basenative propose --role product-manager --model none   # print prompt for Hermes/Antigravity/Chief
node tools/pm/agent.mjs basenative propose --role product-manager --reply reply.json --write
```

- **Models, cheapest first.**
  1. `ollama:<model>`: local, via `OLLAMA_HOST`.
  2. `openrouter:<model>`: DeepSeek, with `OPENROUTER_API_KEY` from `doppler run --`. The key is never printed.
  3. `none`: prints the prompt so any agent can answer it, then pass the reply back with `--reply`.
- **Hermes.** `hermes_delegate` can run the same command on the Mini or the Tower.
- **Applying proposals.** The model returns a JSON array of `add` / `move` proposals (at most 5). The
  runner applies only FSM-legal, role-allowed ones, and every rejection says which check failed.
  `--write` rewrites the markdown and regenerates `pm.generated.js`. The change then ships through
  the normal PR flow (merge on green).
- **Queue.** Accepted tasks become meshq `work` items, by default on the local lane `openclaw@mini`.
  When a PR merges, the worker sets `pr:` and moves the task to `review`/`done`.

The loop, per app:

1. **Product manager.** Proposes or accepts roadmap, specs and metrics.
2. **Project manager.** Breaks accepted roadmap items into tasks.
3. **Queue.** Tasks go to meshq.
4. **Workers.** Open PRs.
5. **CI / project manager.** Move tasks to done with proof.
6. **Owner.** Sees it all on `/pm` and decides only `spend: yes` and product direction.

## D1 mirror (phase 2 design, not applied)

```sql
CREATE TABLE pm_item (app TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
  title TEXT NOT NULL, props TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL, PRIMARY KEY (app, id));
CREATE TABLE pm_event (app TEXT NOT NULL, id TEXT NOT NULL, from_status TEXT, to_status TEXT NOT NULL,
  role TEXT NOT NULL, at TEXT NOT NULL, note TEXT);
```

- CI upserts from `pm.generated.js` on deploy, so the UI can show cross-app views and history.
- Owner actions on `/pm` (accept, drop) would write a `pm_event` **and** open a PR that edits the
  markdown. The repo stays the truth.

## New apps

Run `node tools/pm/seed.mjs <app>` (seeds from `content.json` and the app's PRD/README, and never
overwrites), then `node tools/pm/sync.mjs <app>`.

## Phase 2

1. Wire `/pm` on the other 10 apps (task T1 in each `project.md`; local-model sized).
2. A cross-app portfolio board on private.duganlabs.com/pm, reading every app's `pm.generated.js`.
3. A scheduled PM loop: run `status`, then the project-manager `propose` on local Ollama, then `queue`
   to meshq, opening one PR per app only when something changed (Hermes, no paid tokens by default).
4. Owner actions on `/pm` (accept/drop/spend-approve). These open a PR against the markdown, with
   an optional D1 mirror and event log.
5. CI: when a PR body names `PM: <app>/<T#>`, set `pr:` and move the task to done on merge.
6. Call `seed.mjs` from `tools/scripts/new-app.mjs` so every new domain starts with PM files.
7. Product-manager first pass for each app from its PRD (task T2), reviewed on `/pm`.
8. Metrics wired to real sources: dl-leads counts, Cloudflare analytics, and GreenPut FSM events
   for vertical services.
