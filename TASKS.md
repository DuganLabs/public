# TASKS.md — the queue

One queue. Warren is the only approver. Rewritten 2026-11-29 to match what is
actually true — the previous version carried a fictional org chart and a dead
first item.

## How this file works

- Task ID `T-###`, title, owner (a machine), status, and what "done" means.
- Statuses: `todo`, `doing`, `blocked`, `done`.
- Whoever starts a task marks it `doing` here. When it finishes, mark it `done`
  and add a note: what changed, and the link or path to the result.
- Work top to bottom unless Warren reorders it.
- **Approvals stay with Warren.** Live deploys, merges to `main`, purchases,
  deleting things, and outgoing messages. No task overrides that.

## The machines (what they actually are)

- **Mini** — Warren's Mac mini, Mac14,12, M2 Pro, 10 cores, 16 GB unified,
  ~200 GB/s bandwidth. Tailnet name `mini`. Runs Hermes. Local-model work
  starts here because it is the only machine the fleet can reach today.
- **Tower** — Windows PC, RTX 5070 (12 GB VRAM), 32 GB RAM. Tailnet name
  `tower`. Answers `tailscale ping` in 3 ms. **No SSH listener** — ports 22 and
  2222 both time out, so nothing on it can be driven from the fleet yet.
- **Muse VM** — tailnet name `muse`. Separate machine, separate concerns. Muse
  does not own this queue and is not a source of truth for it.

There is no agent named "Chief". There is no OpenClaw gateway layer — that idea
is withdrawn and must not be reintroduced.

## Open tasks

### T-001 — Mini: local model serving, verified end to end
- **Owner:** Mini (Hermes)
- **Status:** done
- **Why:** The Mini is the only machine the fleet can reach today, so it is
  where a local-model baseline gets proven. Whatever works here becomes the
  reference for the Tower.
- **Context:** Ollama 0.40.19, already serving `qwen3:8b`, `ministral-3:8b`,
  `qwen2.5-coder:14b`, plus two 64k-context agent builds
  (`hermes-qwen3-8b-64k`, `hermes-ministral-8b-64k`, both Q4_K_M). Hardware
  ceiling is roughly 11–12 GB of weights with the OS and Hermes resident.
- **Do this:**
  1. Pull `qwen3:14b` (8.6 GB) as the Mini's default local model.
  2. Prove a real generation, not a process listing.
  3. Prove Hermes answers a prompt through that local model.
  4. Record measured tokens/sec and the memory it holds while loaded.
- **Not in scope:** changing the default model in the Hermes config. The Mini's
  primary stays the hosted model; local is a fallback path until Warren says
  otherwise.
- **Done when:** steps 1–4 are true and the numbers are in the note below.
- **Done note (2026-11-29, Mini):** `qwen3:14b` pulled — 9.3 GB on disk, and
  9.7 GB resident at 100% GPU with a 4096 context. Real generation measured:
  **15.76 tok/s** eval (743 tokens), 49.78 tok/s prompt eval, 8.2 s cold load.
  Hermes answered a prompt through it directly:
  `hermes -m qwen3:14b --provider ollama chat -q ...` → `LOCAL_OK`. That model
  did not appear in the fallback chain, so the Mini's primary is unchanged
  (hosted `deepseek/deepseek-v4.1-flash-1017`, which is also the new hard cost
  ceiling for the whole fleet).
  **What fits this hardware** (16 GB unified, ~200 GB/s): comfortable —
  `qwen3:8b` 4.9 GB, `qwen3-vl:8b` 5.8 GB, `gemma3:12b` 7.6 GB,
  `qwen2.5-coder:14b` 8.4 GB, `qwen3:14b` 8.6 GB. Marginal — `gpt-oss:20b`
  12.8 GB (MoE, survives partial offload). Will not work well — `devstral:24b`
  13.3 GB, `mistral-small3.2:24b` 14.1 GB, `qwen3-coder:30b` 17.3 GB. Those
  three are Tower models, not Mini models.

### T-002 — Restore Tower access
- **Owner:** Mini (Hermes), needs a change made on the Tower
- **Status:** blocked
- **Why:** Every Tower task dies at the same wall. `tailscale ping tower`
  returns `pong in 3ms`, so the tailnet is fine; SSH is simply not listening on
  22 or 2222.
- **Do this:** enable OpenSSH Server on the Tower, and if it must run under WSL,
  publish the port through `netsh interface portproxy` and open the Windows
  firewall for it. Then confirm `ssh tower` lands from the Mini.
- **Blocked on:** Warren enabling sshd on the Tower. Nothing else moves until
  this is one line of output.
- **Done when:** `ssh tower` from the Mini returns a hostname.

### T-003 — Tower: local model + agent (after T-002)
- **Owner:** Tower
- **Status:** todo
- **Why:** The Tower has 12 GB of VRAM, so it runs models the Mini cannot.
- **Do this:**
  1. Install Ollama, pull `qwen3:14b` (8.6 GB) — fits entirely in VRAM.
  2. Verify a real generation through it.
  3. Install Hermes and point it at the local Ollama model.
- **Escalation, not default:** `qwen3-coder:30b` (17.3 GB, MoE, ~3.3 B active)
  for agentic coding once the 14 B path is proven. `devstral:24b` (13.3 GB) and
  `gpt-oss:20b` (12.8 GB) are the other two that fit the VRAM budget.
- **Done when:** the Tower serves a local model and Hermes answers through it.

### T-004 — Repo: settle the rewritten history
- **Owner:** Mini (Hermes)
- **Status:** done
- **Why:** `origin/main` was force-pushed. Local `main` and `origin/main` have
  **no common ancestor** — 40 local commits (through "wire real KV namespace
  IDs", PR #13) are orphaned against 1129 upstream commits. Nine local branches
  are in the same state, several with ahead/behind counts in both directions.
  Nobody should branch off this checkout until it is settled.
- **Do this:**
  1. Local `main` is reset to `origin/main` and clean. Done.
  2. Back up the orphaned tip (`b84526a3`) — it is on no remote. Done, as the
     local branch `backup/main-pre-rewrite-b84526a3`.
  3. Audit each remaining local branch for commits that exist nowhere upstream.
     Salvage anything real as a patch; delete the rest.
- **Approval needed:** deleting local branches.
- **Done when:** every local branch either tracks a real upstream tip or is
  gone, and the orphaned commits are either salvaged or backed up.
- **Done note (2026-11-29, Mini):** Audited all five stale branches with
  `git cherry origin/main`. Four of five had every commit already
  patch-equivalent upstream; only two commits anywhere were genuinely unique.
  Both were exported as `.patch` files before deletion. Deleted
  `feat/blog-ecosystem`, `feat/blog-engine-and-transitions`,
  `feat/sitemap-canonicals`, `feat/view-transition-css-layer`,
  `fix/duganlabs-favicon-meta`. Remaining refs: `main` (clean, tracks
  `origin/main` at `273c7a9c`), `backup/main-pre-rewrite-b84526a3`, and
  `chore/tasks-queue-cleanup`.
  Salvage patches: `~/ai-agent-home/hermes/cache/scratch/salvage-20261129/`
  — a view-transition CSS refactor (its `@view-transition` rule already exists
  on `origin/main`, so it is superseded) and a 14-line `PRD.md` backlog edit
  (that file no longer exists upstream after the restructure, so the patch
  needs rehoming into `docs/` before it means anything).

### T-005 — Home server gateway
- **Owner:** unassigned
- **Status:** blocked
- **Why:** Parked by Warren pending a parts inventory. Do not buy or build
  anything for this.
- **Done when:** the server exists and Warren reopens the task.
