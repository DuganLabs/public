# Product + project management for every DuganLabs app (libs/pm)

Status: phase 1. The following are on main:

- the PM model and lifecycle FSM;
- a card-per-file kanban and feature briefs per app;
- the generated root `BOARD.md` rollup (not committed) and cross-app epics;
- a CI linter;
- `/pm` on private.basenative.com;
- agent role packs and the runner;
- boards and briefs seeded for all 11 domain apps, and for every domain `new-app.mjs` creates.

Phase 2 is listed at the end.

## Why

Every app gets a TPM (what and why) and a SEM (how and when), both as
**code** (`libs/pm`: model, FSM, lint, UI) and as **agents** (role packs plus a runner that local
models can run). The repo is the memory. Any agent can pick up any app cold, and a human reads the
same files.

Two roles, split by board column so they never overlap:

- **TPM (Technical Product Manager)** owns briefs, priorities and acceptance criteria, plus the
  **Backlog** and **Ready** columns. It writes briefs, roadmap items and metrics, and accepts cards into
  Ready (or drops them). Pack: `libs/pm/agents/tpm.md`; role id `tpm`.
- **SEM (Software Engineering Manager)** owns **In Progress**, **Review** and **Done**. It breaks
  accepted briefs into cards (they land in Backlog). After the TPM accepts a card into Ready, the SEM
  runs Ready -> In Progress -> Review -> Done. It dispatches engineering by passing the argv that
  `node tools/pm/agent.mjs <app> queue` prints to `meshq.py`, and keeps PRs and CI moving.
  Pack: `libs/pm/agents/sem.md`; role id `sem`.

The FSM enforces the split: a SEM move into Backlog/Ready, or a TPM move into In Progress/Review/Done,
is refused with the owning role named. The owner can make any move; only the owner accepts `spend: yes`.

## Files: repo markdown is the source of truth

```
pm/EPICS.md                             cross-app epics E# (hand-written)
apps/<app>/pm/product.md                vision, personas, roadmap R#, metrics K#, notes
apps/<app>/pm/cards/<ID>.md             one card per file (template: libs/pm/templates/card.md)
apps/<app>/pm/briefs/<ID>-<slug>.md     feature briefs (template: libs/pm/templates/brief.md)

GENERATED, never committed (.gitignore; node tools/pm/sync.mjs, run by pnpm install):
BOARD.md                                monorepo rollup
apps/<app>/pm/BOARD.md                  kanban view: Backlog / Ready / In Progress / Blocked / Review / Done / Dropped
apps/<app>/pm/pm.generated.js           parsed + linted model the Worker imports
pm/epics.generated.mjs                  parsed pm/EPICS.md for the portfolio Worker
```

- `node tools/pm/sync.mjs` lints everything and writes the generated files above (local only).
- `node tools/pm/sync.mjs --check` runs in `nx run pm:test` in CI, and CI independently runs `pnpm repo-index --check` after install regenerates the index. Each fails on any lint error (or, for the index, stale output) and names the file and the check
  that failed.
- Agents change these files only through PRs, so every change gets review, history and CI.
- D1 is a **mirror** for the UI (phase 2), never the source of truth.

### P5 delivery phase — compare the owner board with D1

The first [source acceptance card](../../apps/duganlabs/pm/cards/T357999.md)
checks whether a D1 snapshot can reproduce the Git task backlog before any
change of writer. Git still supplies the owner board and all edits. This work
can proceed alongside the existing P0–P3 cards without changing their scope.

1. In an isolated test database, load the tenant fixture and
   [mirror schema](../../services/tenant-site/migrations/pm/0001-authority.sql).
   The schema is outside the Worker's configured migration directory.
2. The internal `importPmMirror` caller supplies the verified owner portfolio,
   reviewed Git SHA and expected mirror version. One immutable event records
   the snapshot and updates its task rows atomically. Retrying the current
   revision with identical content adds no event.
3. With `GREENPUT_PM_MIRROR_ENABLED=true` in the test fixture, the primary
   owner's unfiltered `GET https://admin.duganlabs.com/projects` compares
   the normalized tasks, including properties and empty boards. A match
   shows the imported SHA prefix. Missing, stale or unavailable data leaves
   the Git board readable. The request never imports or updates tasks.

Run `node --test services/tenant-site/test/pm-mirror.test.mjs services/tenant-site/test/engineering.test.mjs`
after generating the boards. The flag is off by default. Live migration,
import, writer fencing, cutover and rollback require separate review.

#### P5 queue authority for task cards

The [internal queue](../../services/tenant-site/src/pm-queue.js) requires
`enabled: true`, a verified owner portfolio and an explicit generation.
It has no Worker route or dispatch binding. The [isolated schema](../../services/tenant-site/migrations/pm/0003-queue.sql)
extends the two PM migrations outside the deployed migration directory.
Run `node --test services/tenant-site/test/pm-authority.test.mjs services/tenant-site/test/pm-ei-task.test.mjs`
after generating boards to exercise it in disposable databases.

The authority row has one writer phase and a monotonic generation. The
original mode and epoch identify the legacy import format. A transition
compares the tenant, phase, generation, import version and SHA, edit
revision and task digest in the update. Reopen the handle after a write.

| Phase | Allowed operation | Condition for leaving |
| --- | --- | --- |
| Git | Git owns card edits. Only generation 1 permits background mirror imports. | Acquire the external Git fence, then pin the final reviewed SHA and portfolio digest. |
| Frozen | Import the exact pinned snapshot. | Verify the event, projection and Markdown round-trip before granting D1. |
| D1 | Rename a card or process the synthetic EI finding. | Increment the generation to stop edits and invalidate leases before export. |
| Export | Read the latest committed definitions and empty board list. | Verify parsed files and an independently loaded restored Git portfolio at the reviewed SHA. |

A rename appends an immutable revision and updates the projected card
in one statement. The import digest remains attached to the original
snapshot. Lease acquisition persists its generation. Completion checks
the active grant, claim generation, worker, import version, fence and
expiry in the same write. The receipt has no external effect.

#### External dependency for Git enforcement

The database cannot prevent a Git merge. Before any promotion, a trusted
merge path must serialize the freeze with every ref update that adds,
changes, renames or deletes `apps/*/pm/cards/*.md`. This includes manual
PRs, owner actions, CLI writes, merge-proof automation and changes already
queued. Stop new admission, drain or reject outstanding ref updates,
then read the final head and definitions while the fence is held.
A prior green PR check alone can become stale.

Keep the fence through D1 operation and recovery. During export, allow
only the reviewed restore against the expected Git head. Reload those
definitions at the resulting SHA, verify parity, then grant Git a fresh
generation before reopening ordinary merges. If the restore or ref result
is uncertain, keep both writers stopped. No hosted fence is installed by
this code. Briefs, product files and epics remain in Git.

### Compare an existing checkout with main

An unresolved card is any card outside Done and Dropped, including ideas and backlog. Active counts Ready, In Progress and Review. Blocked remains separate. Open briefs require their own acceptance review. A completed epic can still have unresolved brief acceptance. Keep its terminal history visible. Check the individual criteria and the PR evidence before closing any brief.

The generated private boards show the last Git change to portfolio records with its commit time when clean history is available. The owner portfolio also reads the most recent verified shared Worker event from EI. This historical receipt may have a different source. Neither the render time nor a merged implementation proves current serving or acceptance. Missing evidence stays unknown. Optional card properties `delivery` and `receipt` give the remaining acceptance step and comma-separated GitHub release run numbers. Use the existing [owner release record](../architecture/greenput-owner-delivery.md) for the review boundary. This read-only projection leaves P5 authority and the mirror unchanged.

Before assigning open work, refresh the remote reference with `git fetch origin main`
and run `node tools/pm/reconcile.mjs` from the checkout you are assessing.
Use `--ref=<commit>` to pin a review or `--json` to save the comparison privately.
The report compares the app and card ID across the current files, including
uncommitted work, and the named Git tree. It separates active work, backlog and
additional upstream work. It never writes cards, changes branches or fetches.

The reference totals count `done` and `dropped` separately across all boards,
including cards omitted from the open work lists. JSON exposes these counts as
`referenceClosed.done` and `referenceClosed.dropped`. The report always marks
`productionEvidence` as `not_assessed`. Before reporting a change live, check the
production target's serving revision and verify the behavior users see. For
releases through **Promote verified build**, check that target's verified
production receipt in `release.json` against the intended change.

Check referenced PRs against the merged change and the applicable acceptance
evidence. Review changed titles and missing IDs before carrying work forward.
An absent card has no implied disposition. Keep deployment, consent, receipt
and commercial acceptance separate from the engineering status.

### Cards: `apps/<app>/pm/cards/<ID>.md` (one file per card)

```md
# T483920 — Serve /pm from the basenative Worker

- status: review
- brief: F2
- epic: E1
- priority: P2
- size: S
- pr: https://github.com/DuganLabs/public/pull/91
```

- The title line is `# <ID> — Title`; the file name is `<ID>.md`. Header lines are `- key: value`. `status` is required
  and is one of the lifecycle states. The kanban column follows from it: Backlog = `proposed` or `idea`, Ready =
  `accepted`, In Progress = `in_progress`, Blocked = `blocked`, Review = `review`, Done = `done`, Dropped = `dropped`. Moving a card is a one-line
  edit of its own file.
- **Ids.** Existing T-numbers (`T1`..`T63`) are stable and never reused. A new card or brief gets a collision-free id:
  the prefix and six random digits (`T483920`, `F207415`), from `newId()` in `libs/pm/src/model.js`. The runner, `new-app` and
  `node tools/pm/new-card.mjs` use it. Do not pick max+1 by hand: two branches that both do that choose the same number.
  Two PRs that somehow chose the same id still cannot merge silently: the file name is the id, so git reports an add/add
  conflict and lint reports `duplicate id`. The global id is `<app>/<ID>`.
- **Order.** Inside a column cards sort by `priority` (P0 first, none last), then `created` (a date, optional), then id.
  There is no hand-ordered list to keep in sync, which is what made boards conflict.
- Card props: `brief` (F#), `epic` (E#), `roadmap` (R#), `milestone` (M#), `priority`, `created`, `size`, `lane` (meshq lane),
  `meshq`, `pr`, `why`, `by`, `last` (last move, written by the runner).
- `apps/<app>/pm/BOARD.md` is a **generated view** of these files (see below). Do not edit or commit it. Milestones are not
  supported in card files (no board used them).

### Nothing generated is committed, and nothing a PR edits is shared

Two PRs conflicted on the generated board files (the root `BOARD.md`, `repo-index/boards.md`, `pm.generated.js`) and on
duplicate card numbers, and every conflict meant a rebase that made `warren-approved` stale. A `.gitattributes` merge
driver cannot fix that: GitHub's server-side merge ignores them. So the layout removes the conflict instead:

| What | Where | Committed | Why it cannot conflict |
|---|---|---|---|
| Card, brief, product, epics | `apps/<app>/pm/cards/<ID>.md`, `pm/briefs/<ID>-slug.md`, `product.md`, `pm/EPICS.md` | yes | one file per item; a PR touches only the files of the items it changes; new ids are unique |
| Per-app board view, `pm.generated.js`, `pm/epics.generated.mjs`, root `BOARD.md` | generated | **no** (`.gitignore`) | not in any diff |
| Generated repo index views | `pnpm repo-index` | **no** (`.gitignore`) | generated from the combined checkout; only the bootstrap `repo-index/README.md` is tracked |

`node tools/pm/sync.mjs` writes the generated files. `pnpm install` runs it (root `postinstall`), `tools/ci/guard.sh` runs it
(so the pre-PR check regenerates and lints), and `nx run pm:test` runs `--check`. `--check` fails on an invalid source, on a
leftover hand-written `BOARD.md`, and on any generated file that git tracks. If a Worker import of `pm.generated.js` fails,
you have not run `pnpm install` or `node tools/pm/sync.mjs`.

Coming from a branch cut before this change (it edits `apps/<app>/pm/BOARD.md`): rebase once, take `git rm` for the board
conflict, then `node tools/pm/migrate-cards.mjs --write` on the old board text (`git show <old-base>:apps/<app>/pm/BOARD.md`
into the path first), and keep only the card files you changed. Ids are unchanged. Merge proof (`pm-merge.yml`) now rewrites
only the named card or brief file.

### Feature brief: `apps/<app>/pm/briefs/F#-<slug>.md`

Each brief has a header and seven sections:

- Header: `status` (an FSM state), `owner`, `roadmap`, `epic`, `cards` (T# list) and `prs`.
- `## Problem`
- `## Users` (personas from product.md)
- `## Outcome`
- `## Scope` (In / Out)
- `## Acceptance criteria` (`- [ ]` / `- [x]` checkboxes)
- UI briefs copy the Design ACs checklist in `libs/pm/templates/brief.md` (`## Design ACs (UI briefs)`).
- `## Metrics` (name the real source)
- `## Links`

Seeded briefs come only from repo facts and the owner's Dec 5 brand sheet. Unknowns stay `todo`.

### Root `BOARD.md` and `pm/EPICS.md`

- `pm/EPICS.md` holds the hand-written cross-app epics (`- [status] E# — Title` with `apps:` and `why:`).
  Cards and briefs join an epic with `epic: E#`.
- The root `BOARD.md` is generated and not committed (`node tools/pm/sync.mjs`). It has:
  - an epic table (cards done/total and the briefs in each epic);
  - a per-app column count table;
  - Review, In Progress and Ready across all apps;
  - every brief with its acceptance progress.

### Decision: TASKS.md stays the claim queue's pointer, fed from the boards

We **keep** the TASKS.md → meshq claim flow and feed it from Ready cards. We do not fold
TASKS.md into the root board:

- **The queue does a different job.** meshq gives atomic claims, leases, the pusher and rejection
  notes. A markdown board can't do any of that without merge races, and a claim per PR would be slow.
- **Agents already depend on it.** Hermes, OpenClaw, Antigravity and the pusher read TASKS.md and
  use meshq today. Changing what they read would break them for no gain.
- **Each layer has one job.** The boards are the **plan** (what and why, visible to the owner).
  meshq is **execution** (who is doing it right now).
  - `node tools/pm/agent.mjs <app> queue` prints JSON of `meshq.py add` argv for Ready cards (`accepted`, no `meshq` id), then exits. Each object is `{ id, argv }` and `argv` is `add --to <lane> --kind work --title <title> --body <body>`. Default lane is `openclaw@mini` (a card `lane:` prop or `--lane` overrides it).
  - Enqueue by running that argv with `meshq.py` on the Mini (`MESHQ_DIR` on the Mac mini, `MESHQ_ME` set; see `TASKS.md`):

    ```bash
    meshq.py add --to <lane> --kind work --title "<title>" --body "<body>"
    ```

  - When the pull request merges, CI sets `pr:` from a `PM: <app>/<id>` line in the body (a title that starts with that token counts too) and leaves the column unchanged. The SEM moves the card.

TASKS.md now carries two lines that point at `BOARD.md` for planning. Its existing meshq
instructions are unchanged.

## Lifecycle FSM (`libs/pm/src/fsm.js`)

The FSM governs cards, briefs, roadmap items, metrics, milestones and epics.

`idea → proposed → accepted → in_progress → review → done`, plus `blocked` and `dropped`. It uses
an explicit transition table (GreenPut's settled-table shape) and a pure `canTransition`.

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

`refusal()` returns the exact check that failed, never just "no". The guards:

- **Lanes.** Who may enter a state is `ENTER` in `libs/pm/src/fsm.js`, for every kind. Backlog (`proposed`), Ready (`accepted`) and `dropped` are the TPM and the owner. The TPM accepts cards Backlog -> Ready. A SEM move into Ready is refused: `sem may not move an item to accepted (Backlog and Ready belong to the TPM)`. The SEM picks cards up from Ready and runs Ready -> In Progress -> Review -> Done (`accepted` -> `in_progress` -> `review` -> `done`). Workers may also enter In Progress and Review. CI may enter Done when `pr:` or `prs:` is set. The TPM may not enter In Progress, `blocked`, Review or Done (`In Progress, Review and Done belong to the SEM`).
- **Money.** `spend: yes` is accepted **only by the owner**. Agents can't commit DuganLabs to a
  charge.
- **Proof.** `done` needs a merged PR (`pr:` / `prs:`) or the owner.
- **New items.** New cards and briefs always enter as `proposed`.

The linter (`lint()` in `model.js`) adds cross-file rules:

- IDs are unique and the prefix matches the kind (R, K, M, T, F, E).
- Every reference resolves: brief, epic, roadmap and milestone.
- A card names its brief with `brief: F#`. A brief's cards are derived from that (an older `cards:` list on a brief still lints and must link back), so adding a card never edits the brief.
- A card in Done needs `pr:`.
- A done brief needs `prs:`, every acceptance criterion checked and all of its cards in Done.
- Generated boards have seven columns in order. The parser also accepts legacy five-column boards with explicit blocked and dropped states.
- Briefs need all seven sections and at least one checkbox.

## UI: `private.<domain>/pm` (`libs/pm/src/page.js`, `handler.js`)

**Gate.** `pmUpstream({ content, pm, next })` is the `upstream` of the existing
`createPrivateGate`. The passkey gate runs first and fails closed: with no owner session, `/pm`,
`/pm/briefs/<F#>` and `/pm.json` return 302 to `/login`. Nothing is served on the apex.

**Routes.**
- `/pm` has the stats, the seven-column kanban (stacked on narrow screens), and a brief list with
  acceptance progress. Below that come milestones, the roadmap, personas and metrics.
  - It includes the native `<pm-filter>` web component ("Everything" / "Open work", with
    `aria-pressed` and a live count). Without JS everything is listed.
- `/pm/briefs/F#` renders one brief with an escape-everything markdown subset: paragraphs, lists,
  checkboxes, `code`, and http(s) links only.
- `/pm.json` returns the model.

**Page rules.** It is server-rendered with the shared BaseNative `layout` and tokens. It uses a
nonce CSP, no inline style attributes, `private, no-store` and `noindex`.

**Writing (duganlabs T9, brief F7).** A signed-in owner (role `owner`) sees Accept, Set priority, Mark done and Drop on each card, and Accept and Drop on briefs. Each button POSTs JSON to `<board>/actions` (`/pm/actions`, `/owner/pm/actions`, or `/pm/duganlabs/actions` on the portfolio host). `libs/pm/src/actions.js` checks the move with `refusal()` and `transition()` as `owner`, then opens one pull request that edits only that card or brief file; nothing changes until it merges, and CI stays the merge gate. Prioritize sets `rank:` so the card sorts first in Backlog or Ready (`cardOrder` reads rank before priority). An owner-closed done card gets `closed_by: owner` instead of `pr:`. Readers (svc-test-owner), unknown roles and signed-out requests get 403 or the login redirect and never reach GitHub. Cross-origin and non-JSON posts are refused. The PR is opened with `PM_GITHUB_TOKEN` (Doppler `duganlabs`, fine-grained PAT with Contents and Pull requests write on DuganLabs/public); without it the action answers 503 and opens nothing. `PM_ACTIONS_DRY_RUN=1` records the PR without calling GitHub. Agents still write through the runner.

**Rollout.** `mountPmBoard` in `libs/pm/src/mount.js` is the one wiring. It is used by basenative and by boxsized, greenput, hipowerinc, pendingbusiness (`/owner/pm`), t4bs (`/owner/pm`), theduganhouse, visitnorthwood, warrendugan and warrenmd. duganlabs does not mount a second board: `private.duganlabs.com/pm` is the portfolio.

## Agents

**Role packs.**
- `libs/pm/agents/tpm.md` covers briefs, roadmap and metrics.
- `libs/pm/agents/sem.md` covers board cards and milestones.

Both are short on purpose so they fit local models.

**Runner.** The CLI is `tools/pm/agent.mjs`, with its logic in `libs/pm/src/runner.js`. It has no side
effects except `--write`.

```bash
node tools/pm/agent.mjs basenative status        # deterministic: ready / blocked / review / briefs without cards
node tools/pm/agent.mjs basenative queue         # prints JSON of `meshq.py add` argv for Ready cards with no meshq id, then exits
node tools/pm/agent.mjs basenative propose --role sem --model ollama:gemma4:12b --write
node tools/pm/agent.mjs basenative propose --role tpm --model none   # print prompt for Hermes/Antigravity/Chief
node tools/pm/agent.mjs basenative propose --role tpm --reply reply.json --write
```

**Models, cheapest first.**
1. `ollama:<model>`: local, via `OLLAMA_HOST`.
2. `openrouter:<model>`: DeepSeek, run under `doppler run --` so the key comes from Doppler. The
   key is never printed.
3. `none`: prints the prompt so any agent can answer it.

`hermes_delegate` can run the same command on the Mini or the Tower.

**Proposals.** The model returns at most five `add` / `move` proposals as JSON. A brief `add` fills
the template sections. The runner applies only FSM-legal, role-allowed moves and gives a reason
for every rejection. `--write` rewrites `product.md`, the changed card files and the briefs (new items get collision-free ids), then runs `sync.mjs`.
The result ships through the normal PR flow and merges on green.

**The loop, per app:**
1. The TPM writes or accepts briefs, roadmap items and metrics.
2. The SEM breaks accepted briefs into cards. New cards land in Backlog (`proposed`). The SEM leaves them there: Ready is a TPM accept (`proposed` -> `accepted`).
3. The TPM accepts cards Backlog -> Ready, or drops them. Only the owner accepts `spend: yes`.
4. The SEM picks up from Ready and moves Ready -> In Progress -> Review -> Done (`accepted` -> `in_progress` -> `review` -> `done`). Workers may move a card through In Progress and Review. Done needs `pr:` or `prs:` unless the owner closes it. CI stamps that proof on merge and does not move the column. The SEM makes the Done move.
5. `node tools/pm/agent.mjs <app> queue` prints JSON of `meshq.py add` argv for Ready cards with no `meshq` id, then exits. Enqueue with `meshq.py add --to <lane> --kind work --title "<title>" --body "<body>"`.
6. Workers open PRs.
7. The owner reads `/pm` or the root `BOARD.md` and decides `spend: yes` items and product direction.

## D1 mirror (phase 2 design, not applied)

```sql
CREATE TABLE pm_item (app TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
  title TEXT NOT NULL, props TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL, PRIMARY KEY (app, id));
CREATE TABLE pm_event (app TEXT NOT NULL, id TEXT NOT NULL, from_status TEXT, to_status TEXT NOT NULL,
  role TEXT NOT NULL, at TEXT NOT NULL, note TEXT);
```

## New apps

`node tools/scripts/new-app.mjs <domain>` scaffolds the GreenPut tenant app, then calls `seedApp` in
`tools/pm/seed.mjs` for that app. The seed writes:

- `product.md` from `content.json`. The default new-app content is `status: coming-soon` and
  `todo: true`, with no headline or idea, so the vision line is `todo` and no product claims are
  added. When headline and idea are present, the vision is those sentences joined the way
  `seedProduct` already joins them.
- `cards/T1.md` and `cards/T2.md`, the E1 cards: T1 in Ready (`Serve /pm from the <app> Worker …`) and T2 in Backlog
  (`First TPM pass: briefs from content.json and the README/PRD`), both `roadmap: R2` and `size: S`.
- an empty `briefs/` directory, including the `.gitkeep` the seed writes.

It does not write `project.md`. Neither step overwrites existing files, so a second run leaves
`product.md`, `cards/`, `briefs/` and `content.json` as they are. Then run `node tools/pm/sync.mjs`
so the new app joins the generated root `BOARD.md`. The seeded roadmap R2 and epic E1 both exist, so those
refs lint.

`node tools/pm/seed.mjs [app...]` still seeds any app that already has `content.json` and no `pm/`.

## Phase 2

1. Wire `/pm` on the other domain apps. Done for the nine apps whose private host can carry a single-app board. `private.duganlabs.com/pm` stays the portfolio (item 2).
2. Build a portfolio view on private.duganlabs.com/pm that renders the root `BOARD.md` data across
   apps, with epics.
3. Done (duganlabs T8, brief F6). `node tools/pm/loop.mjs [--dry-run] [--merge] [--model ollama:qwen3:14b] [--app <app>]` runs `status`, `propose --role tpm`, and `propose --role sem` per app via `OLLAMA_HOST` only (refuses non-`ollama:` models and strips `OPENROUTER_API_KEY`). Unchanged apps open no PR; changed apps open at most one PR on `pm/loop-<app>` editing only that app's PM source files (checked with `sync.mjs --check`), and `--merge` squash-merges only after `verify` and all CI checks are green. Scheduled wrapper: `tools/pm/run-loop.sh` (Mac mini `ollama:qwen3:14b` or Tower `ollama:gemma4:26b-a4b`) and macOS LaunchAgent template `tools/pm/com.duganlabs.pm-loop.plist.example`.
4. Add owner actions on `/pm` (accept, drop, approve spend, move a card). Each opens a PR against the
   markdown, with an optional D1 mirror and event log.
5. Done. `.github/workflows/pm-merge.yml` runs when a pull request merges to main. A body line `PM: <app>/<id>` (or a title that starts with that token; id is an existing T# card or F# brief) makes CI open one follow-up pull request. That pull request sets `pr:` on the card or appends the URL to `prs:` on the brief, and rewrites only that card or brief file (the generated files are not committed). It squash-merges after `verify` is green. Main stays pull-request only (the ruleset has no bypass, and the workflow uses only `GITHUB_TOKEN`). The column does not change. A body with no `PM:` line changes nothing. An unknown id is not created. The follow-up title, body and diff contain no `PM:` line. The SEM moves the card to Done.
6. Wire metrics to real sources: dl-leads counts, Cloudflare analytics, and GreenPut FSM events for vertical services.

Every brief needs `tier:` and `worker:` header fields. See `docs/agentic/brief-dispatch-policy.md`; SEM refuses to dispatch a brief without them.
