# AGENTS.md: rules for every agent (and human) working in this repo

This monorepo is the **single home** of every Dugan Labs domain (`apps/<domain>`),
the shared libraries, the standards, and the control plane (CI, deploy, Doppler,
Cloudflare infra). If a rule is not here or in `standards/`, it is not a rule.

**This repository is PUBLIC.** Read `standards/public-repo.md` before your first commit.

**Read `repo-index/INDEX.md` first** before searching or editing. It is the slim top level: every app, the shared hotspots, and pointers to sub-indexes (`repo-index/{apps,routes,secrets,basenative,boards}.md`) that you open only when the task needs that detail. Machine-readable detail is in `repo-index/index.json` and `repo-index/symbols.tsv`. Regenerate with `pnpm repo-index`; CI and the local Mac flow fail if it is stale (`pnpm repo-index --check`).

## Map
| Path | What |
|---|---|
| `repo-index/` | Generated map: `INDEX.md` (read first, slim), sub-indexes `apps.md` `routes.md` `secrets.md` `basenative.md` (on demand; boards are not indexed, run `node tools/pm/sync.mjs`), `index.json`, `symbols.tsv`. |
| `apps/<domain>/` | One per domain, a GreenPut tenant. `content.json` (tenant contract) + `src/index.js` (`createTenant` from `@duganlabs/greenput`, owner `/pm` board mounted), `wrangler.toml`, `deploy.json`, `project.json` (identity only; targets inferred by `tools/nx/coming-soon-site.js`). New one: `new-app.mjs`, see docs/greenput/onboarding-micro-site.md. |
| `services/leads/` | `dl-leads` Worker + D1: the one lead store. No public route; reached only via the `LEADS` service binding. |
| `apps/duganlabs/private/` | The previous duganlabs.com site, now served at private.duganlabs.com behind Cloudflare Access. |
| `libs/pm/` | TPM + SEM kit: a card-per-file kanban per app (`apps/<app>/pm/cards/<ID>.md`; new ids are collision-free, T-numbers stay), feature briefs (`pm/briefs/F#-slug.md`, template `libs/pm/templates/brief.md`), `product.md`, a lifecycle FSM and linter, the `/pm` board on private.<domain>, and agent role packs. `tools/pm/` seeds, syncs (generated, uncommitted `BOARD.md` views and `pm.generated.js`, never in a PR) and runs the PM agents. See `docs/agentic/pm.md`. |
| `libs/basenative/` | BaseNative UI and runtime for every site: `createSite`, page shell, brand, headers, the private-host gate and owner passkey login (`src/auth/`, protected). Never imports GreenPut (ADR 0008). |
| `libs/greenput/` | GreenPut tenant hosting: `createTenant`, the `/api/lead` signup vertical, consent, mailer, billing. Builds on `@duganlabs/basenative` only. Owns the 11-site parity snapshot and the brand, gate and site tests. |
| `tools/deploy/` | `build-worker.mjs` (build once), `deploy.sh <app> <stage>`, `deploy.schema.json`, `push-runtime-secrets.sh`. |
| `tools/secrets/` | Names-only manifest and `drift.mjs` (CI fails if a Worker has a secret name Doppler does not). |
| `tools/ci/guard.sh` | Public-repo guards (Plaid, secret files, PII). |
| `tools/audit/post-deploy.sh` | Lighthouse on production after deploy (report-only). |
| `tools/scripts/` | `new-app.mjs` GreenPut tenant scaffold (see New micro-site), `check-content.mjs`. |
| `infra/cloudflare/` | Terraform: Access, Turnstile, D1. Applied only with Warren's yes. |
| `standards/` | Design, accessibility, web platform, CI, deploy, secrets, public repo, feedback loop. |

## DuganLabs AI Org Structure
- **Owner:** Warren Dugan. Communicates only with **Chief**; Chief's approval speaks for Warren on DuganLabs work, including `warren-approved` on internal PRs. Only outside contributors' PRs go to Warren.
- **Chief (CEO & COO):** Triages goals, sets priorities, keeps boards and fleet in sync, approves/merges internal work, and reports business outcomes to Warren.
- **Executive Office (reports to Chief):**
  - **CAO** — Engineering lead (platform, architecture, data, specs/ADRs)
  - **CTO** — Infrastructure, machines, Cloudflare, lead monitoring, tooling
  - **CGO** — Marketing, SEO, AEO, growth
  - **CFO** — Household finance (read-only)
  - **CDO** — Design, accessibility, brand QA
  - **CIO** — Usage, intelligence, model routing
- **Middle Management (reports to Executive Office & Chief):**
  - **TPM** — Owns all PM job boards, grooming, prioritization, acceptance criteria, and `tools/pm/sync.mjs`
  - **SEM** — Software Engineering Manager (PR merges, deploys, live verification, execution)
- **Execution model:** Individual work runs through each role's subagents (local Ollama on Windows Tower and Mac mini; read `repo-index/INDEX.md` first; commit with the single noreply identity `Warren Dugan <23459839+warrendugan@users.noreply.github.com>`; Doppler project `duganlabs` is the sole secret source).

## Non-Negotiable Architecture Rules (Warren, 2026-12-19)
1. **100% BaseNative across every web property:** Every page of every domain (all 11) and every subdomain (`www`, `private.*`, owner hubs, portals, apps, docs) must render strictly from the BaseNative library (`libs/basenative/`: tokens, elements, components, composites). Zero custom UI code, one-off CSS, or rogue themes outside BaseNative. One domain brand config drives every subdomain automatically. Missing UI patterns are built inside BaseNative, never inside app folders.
2. **Zero new monorepo app directories for GreenPut businesses:** Never add a new `apps/<business>/` folder in `DuganLabs/public` to onboard a GreenPut customer. GreenPut holds business configuration (domain, brand, copy, pages, forms, settings) as data and generates the entire customer web property through the BaseNative declarative builder (elements, components, composites). Preserve **ADR 0008**: BaseNative never imports GreenPut.

## PM Job Boards & Current Strategic Epics
All work lives in per-product PM boards committed as card-per-file Markdown plus shared epics in `pm/EPICS.md`:
- **Board paths (`apps/<product>/pm/`):** `apps/basenative/pm/`, `apps/boxsized/pm/`, `apps/duganlabs/pm/`, `apps/greenput/pm/`, `apps/hipowerinc/pm/`, `apps/pendingbusiness/pm/`, `apps/t4bs/pm/`, `apps/theduganhouse/pm/`, `apps/visitnorthwood/pm/`, `apps/warrendugan/pm/`, `apps/warrenmd/pm/` (each holds `product.md`, `cards/<ID>.md`, and `briefs/F#-slug.md`).
- **Live `/pm` portals:** `https://private.<domain>/pm` (behind Cloudflare Access / owner passkey).
- **PM tooling (`tools/pm/`):** `node tools/pm/sync.mjs` (generates uncommitted `BOARD.md` views and `pm.generated.js`), `node tools/pm/sync.mjs --check`, `node --test 'libs/pm/test/model.test.mjs'`, and `node tools/pm/verify-ci.mjs`.

**Strategic Architecture Epics (persisted in `pm/EPICS.md` via PRs `#460` & `groom-53`; ADRs `0011`–`0012` via PR `#462`):**
- **Epic `E16` — 100% BaseNative design system across every domain & subdomain (zero UI code outside BaseNative):**
  - `basenative/T419204` (`F13`, `P1`, `M`, `cao`) — Single domain brand config driving `www` & all subdomains + `basenative.com` (`#f5c518` vs `#e8920a`) unification
  - `t4bs/T582913` (`F5`, `P1`, `L`, `cao`, depends on `basenative/T419204`) — Unify `t4bs.com` (`#c4168a`) & `private.t4bs.com` (`#0C0B09`/`#E8920A`) on 100% BaseNative + game UI composites
  - `duganlabs/T639147` (`F37`, `P1`, `M`, `sem`, depends on `basenative/T419204`) — Unify `duganlabs.com` (`#3730a3`) & `private.duganlabs.com/site` on 100% BaseNative
  - `warrendugan/T748302` (`F3`, `P1`, `M`, `sem`, depends on `basenative/T419204`) — Unify `warrendugan.com` (`#c8102e`) & `private.warrendugan.com/site` on 100% BaseNative
  - `pendingbusiness/T726415` (`F9`, `P1`, `M`, `cao`, depends on `basenative/T419204`) — Unify `apps/pendingbusiness/private/` on 100% BaseNative (retire `bn-components-compat.css` & raw hexes, ADR `0011`)
  - `basenative/T815629` (`F14`, `P1`, `L`, `cao`, depends on `basenative/T419204`) — Audit remaining apps (`greenput`, all 11 domains) & extract missing BaseNative patterns
  - `duganlabs/T904318` (`F38`, `P1`, `S`, `sem`, depends on all 6 above) — CI guard blocking custom non-BaseNative UI/CSS & subdomain theme drift
- **Epic `E17` — Zero new monorepo app directories to onboard GreenPut businesses (GreenPut + BaseNative builder, ADR 0008):**
  - `basenative/T318475` (`F15`, `P1`, `L`, `cao`, depends on `basenative/T419204`) — BaseNative declarative site/page builder (zero GreenPut imports)
  - `greenput/T462819` (`F34`, `P1`, `L`, `cao`, depends on `basenative/T318475`) — GreenPut tenant config schema & data-driven provisioning engine
  - `greenput/T591734` (`F35`, `P1`, `M`, `sem`, depends on `greenput/T462819`) — Zero-monorepo business onboarding workflow in GreenPut (config/UI)
  - `greenput/T683951` (`F36`, `P1`, `M`, `cao`, depends on `greenput/T462819`, `greenput/T591734`) — Migration proof: HiPowerInc onto GreenPut + BaseNative builder & bespoke `apps/<business>` retirement path

## Non-negotiables
1. **No secrets or personal data in the repo, in CI logs, or in commit metadata.** This covers
   config, tests, fixtures, docs, and commit author emails. Secrets live in Doppler.
   Leads live only in D1. The owner email lives only in Worker secrets.
   `tools/ci/guard.sh` and gitleaks enforce this.
   **Hard rule: no secret may sit on Cloudflare Workers, Pages, GitHub, or a machine except
   by coming through the one Doppler project `duganlabs`.** The only writer of Worker secrets
   is `tools/deploy/push-runtime-secrets.sh`. `tools/secrets/drift.mjs` fails CI when a Worker
   or Pages project has a secret name that is not in its Doppler config (`docs/org/DOPPLER.md`).
   Runtime-only secrets (Stripe, Twilio, Plaid, owner auth) stay in unsynced per-target
   configs and are never synced to GitHub.
2. **Plaid is runtime-only.** `PLAID_*` never appears in workflows, GitHub secrets, the
   GitHub-synced Doppler config, or CI logs (`docs/PLAID-SECRETS.md`).
3. **Commit identity.** Agents commit as the single owner identity
   `Warren Dugan <23459839+warrendugan@users.noreply.github.com>`, never a personal or work
   address. Nx Cloud bills per distinct commit author, and the public repo would expose
   the address. Bots (Dependabot) never use Nx Cloud (`standards/ci.md`).
4. **Consequential actions need Warren's explicit yes.** That means merging someone
   else's PR, approving the production environment, `terraform apply`, DNS, Access,
   Doppler, deleting anything, and deploying a site whose `deploy.json` stage is
   `blocked`. Agents merge their own PRs only on green CI; never merge an outside
   contributor's PR.
5. **Show it before you ship it.** Render locally, screenshot desktop and mobile (light and
   dark), critique like a senior designer, and meet the budgets in `standards/web-platform.md`
   (`standards/feedback.md`).
6. **Don't invent facts.** Product copy comes from the live site, the repo, or Warren.
   Unknowns stay `status: todo` with no copy.

## Toolchain
Node 26.14.0 (current LTS, `.nvmrc` / `.node-version`) and pnpm 12.26.0 (`packageManager` in the root and in each product workspace). GitHub Actions reads those files via `node-version-file` and `pnpm/action-setup`. Use that same pnpm locally (Homebrew or Corepack). Workspaces set `pmOnFail: ignore` so the lockfile stays a single YAML document that Nx 20 and other readers can parse.

## Everyday commands
```bash
pnpm install
pnpm exec nx run-many -t check test build       # everything
pnpm exec nx affected -t check test build       # what changed
bash tools/ci/guard.sh                          # public-repo guards
pnpm repo-index --check                         # committed repo index is current
pnpm repo-index                                 # regenerate repo-index/
pnpm run dev:leads:migrate                      # local D1 schema
pnpm exec wrangler dev -c services/leads/wrangler.toml --persist-to .wrangler/state --port 8700
pnpm exec wrangler dev -c apps/greenput/wrangler.toml --port 8701 \
  --var TURNSTILE_SITE_KEY:1x00000000000000000000AA --var DEV_ACCESS_EMAIL:dev@example.com
node tools/scripts/new-app.mjs example.com [--ready|--live|--prod|--checklist]
bash tools/deploy/deploy.sh greenput staging --dry-run
```
`services/leads/.dev.vars` (gitignored) holds Cloudflare's always-pass Turnstile **test**
secret and a local salt. `DEV_ACCESS_EMAIL` works only on localhost.

## New micro-site (GreenPut tenant — legacy scaffold; frozen for new GreenPut businesses)
> **Policy (2026-12-19, Epic `E17`):** Do **not** add new `apps/<business>/` directories to onboard GreenPut customers. New GreenPut businesses onboard as data-driven tenant configuration rendered through the BaseNative declarative builder (`basenative/T318475`, `greenput/T462819`, `greenput/T591734`, `greenput/T683951`). The steps below document only the legacy existing-domain scaffold:

1. `node tools/scripts/new-app.mjs example.com` writes `apps/<name>/`: content.json (tenant contract), a createTenant
   `src/index.js` with the owner /pm board, wrangler.toml, deploy.json (production blocked), project.json and
   package.json; it seeds `pm/` and runs `tools/pm/sync.mjs`. It never overwrites a file.
2. `pnpm install`; once the Turnstile widget lists the domain, `pnpm exec nx run <name>:build`; open the PR.
3. The printed checklist (`--checklist` reprints it) names every live step and its owner: zone, custom domains,
   D1 tenant row, Doppler OWNER_EMAILS, Turnstile widget hostname, brand. new-app does none of them.
4. Go live: a PR that removes `stages.production.blocked` from deploy.json once the checklist is done.
5. Signup is on from the start (content.json `signup`, docs/greenput/onboarding-micro-site.md); no form code in apps.

## Browser support: Baseline target

This repo's Baseline target is Baseline Widely available.

Use a web platform feature (HTML, CSS, JavaScript or a Web API) without a
fallback only when it is Baseline Widely available (see `standards/web-platform.md`).
Anything newer is allowed only as progressive enhancement or with a fallback,
and the PR should say so.

## Modern Web Guidance

Install the [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance)
skill locally before writing or reviewing HTML, CSS or front-end JavaScript,
and follow it within the Baseline target above:

```sh
DISABLE_TELEMETRY=1 npx modern-web-guidance@latest install
```

It writes `.agents/skills/modern-web-guidance/` and `skills-lock.json`.
Both are gitignored (see `.gitignore`); never commit its output. Before
opening a PR that changes a page, also run the local browser check in
[Chrome DevTools MCP: local pre-deploy check](#chrome-devtools-mcp-local-pre-deploy-check).

## Chrome DevTools MCP: local pre-deploy check

Before opening a PR that changes a page, check it in a real browser with
[Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp).
It is a local check only; CI never runs it.

Always run it against a fresh, throwaway Chrome profile:

- Pass `--isolated`, which creates a temporary user-data-dir and deletes it
  when the browser closes.
- Pass `--no-performance-crux`, so performance traces do not send page URLs
  to the CrUX API.
- Pass `--headless` optionally (drop `--headless` to watch the browser).
- Never pass `--autoConnect`, never point it at an everyday or signed-in
  Chrome profile, and do not use an agent's attach-to-running-Chrome browser
  mode for this check.
- Point it at local dev or staging URLs (use production only for read-only
  checks).

Example MCP config (lives in the user's MCP config, e.g.
`~/.gemini/config/mcp_config.json` for Antigravity or `.cursor/mcp.json`,
never committed):

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": [
        "-y",
        "chrome-devtools-mcp@latest",
        "--isolated",
        "--headless",
        "--no-performance-crux"
      ]
    }
  }
}
```

## Model routing
Antigravity reads the full rules from `~/.gemini/GEMINI.global.md` on the Tower. In short:
- **Antigravity (AI Pro)** keeps visual review, interactive architecture and small, fast edits.
- **`hermes_delegate`** (MCP server `hermes`) takes bulk, background, non-interactive or high-token work. Hermes runs local `gemma4:12b` first and escalates to OpenRouter DeepSeek (`v4.1-flash`, then `v4-pro`). It finds files through a repo index, edits them in place and returns only a short summary: status, files with +/- counts and the test result.
- Hermes never commits or pushes. Check its work with `git diff --stat` or the tests, not by reading whole files, then ship it through the normal PR flow.
- On `TIMEOUT` or `FAILED`, finish the work in Antigravity. Don't retry the same call.
- Never share Google OAuth tokens or any API key with a delegated model, and never send secrets or personal data to a cloud model.

## Local models (Ollama) and cheap delegation
Use local models for routine work so cloud tokens go to real thinking. Chief and helpers control Ollama without asking anyone:
- **Mac mini** (loopback `127.0.0.1:11435`): `/Users/dugan/ai-agent-home/tools/ollama/ollama-on [model] [keep_alive]`, `ollama-off [--hard]`, `ollama-status [--json]`.
- **Tower** (loopback `127.0.0.1:11434`, `gemma4:12b` on the RTX 5070), verified 2026-12-05: `C:\Users\warre\chief\tools\ollama\ollama-on.cmd [-Model default] [-KeepAlive 10m]`, `ollama-off.cmd [-Hard]`, `ollama-status.cmd [-Json]`. After the pending `chief` → `ai-agent-home` rename (which leaves a junction at `chief`), the same scripts are `C:\Users\warre\ai-agent-home\tools\ollama\`. Do not create `ai-agent-home` ahead of that rename.
- `off` unloads models and frees VRAM. `-Hard` also stops the :11434 listener and refuses if a request just finished; the official Ollama tray app may start the listener again. None of these touch Hermes or its Ollama on :11435.
- **Cheap routine work** (summaries, lint fixes, log triage, index refresh), Tower CLI: `C:\Users\warre\chief\tools\mcp-bridge\venv\Scripts\python.exe C:\Users\warre\chief\tools\mcp-bridge\hermes_delegate.py --cli --kind summary|triage|lint|index --task "..." --workdir <repo>`. Local first, auto-starts Ollama if it is off, then falls back to OpenRouter `v4.1-flash`. `--kind index` refreshes the repo index with no model.
- Set `HD_IDLE_STOP_S` to stop the :11434 service after that many idle seconds. Models also unload on their own after `HD_KEEP_ALIVE` (default 5m).
|- Local output is a draft: check lint and edit results with `git diff --stat` or the tests before they ship.

## Escalation to Antigravity (AGY)

**Default to `gemma4:12b` locally on Tower Ollama (`http://localhost:11434/v1`).**  

Escalate to unmodified `agy -p` (Google Antigravity CLI v1.5.20, MCP plugins enabled) **ONLY** when:
- Explicitly asked for Antigravity/frontier features.
- `gemma4:12b` fails verification twice.
- A task needs heavy multi-file architecture / WebMCP / Modern Web Guidance / Chrome DevTools MCP checks.

**Never** proxy OAuth tokens or run `agy -p` in background/cron loops.

### AGY verification

After any AGY installation or config change, verify with:
```bash
agy --version    # Should return 1.5.20
agy plugin list  # Confirm chrome-devtools-plugin and modern-web-guidance-plugin enabled
```

### MCP server configuration

AGY only permits MCP tool calls with `permissions.allow: ["mcp(*)"]` in `~/.gemini/antigravity-cli/settings.json`. Do not enable `mcp(hermes)`, `mcp(hermes_delegate)`, `call_mcp_tool` — they are soft-denied.

## 3-Tier Model Routing Architecture

### Tier 1 — Local Ollama on Tower (Default, $0/token)
**Primary:** `gemma4:12b` via `http://localhost:11434/v1`  
**Backup:** `qwen3.5:9b` (lightweight, same endpoint)  
**Future stage:** `gemma4:26b-a4b` / `gemma4:31b` after +32GB DDR4-3200 upgrade

**Hardware constraints:**
- RTX 5070 12GB VRAM ceiling
- PCIe Gen 3 x16 / DDR4-3200 offload characteristics
- MoE `26b-a4b` spills faster than dense 30B–70B models

**Hermes config keys (current values):**
```yaml
model:
  default: gemma4:12b
  api_key: ollama
  base_url: http://localhost:11434/v1
delegation:
  model: gemma4:12b
  provider: ollama-launch
providers.ollama-launch:
  default_model: gemma4:12b
```

### Tier 2 — OpenRouter Cloud Burst (Within $50/mo cap)
**Primary cheap cloud coding:** `deepseek/deepseek-v4.1-flash-1017`  
**Free fallback:** `google/gemma-4-31b-it:free` when available

**Escalation triggers:**
- Local `gemma4:12b` gets stuck or times out
- Batch/Kanban queue overflow
- Token budget approaching limit on local models

**Context windows:** Enforce >=64K on all routed requests  
**Auxiliary mode:** `auxiliary.free_only` cost controls active

### Tier 3 — Subscriptions & Frontier Escalation ($20/mo Google AI Pro via AGY)
**Tool:** `agy -p` (v1.5.20, MCP plugins enabled) from repo root `C:/Users/warre/chief/DuganLabs/.gemini/bin/agy.exe`

**Escalation rules (ONLY when):**
1. Explicitly asked for Antigravity/frontier features
2. `gemma4:12b` fails verification twice in a row
3. Task needs heavy multi-file architecture / WebMCP / Modern Web Guidance / Chrome DevTools MCP checks

**Restrictions (NON-NEGOTIABLE):**
- NEVER proxy OAuth tokens or run `agy -p` in background/cron loops
- Real-time web/marketplace search → GrokBot/Meta Muse only (not OpenRouter/AGY loops)

### Apply Summary
Tier 1 is already configured and active. Tier 2 (OpenRouter) is used when escalation rules trigger. Tier 3 (AGY) follows the explicit escalation rules above — never for routine work or OAuth proxying.

**Verify local:** `ollama show gemma4:12b`  
**Verify AGY:** `agy --version` and `agy plugin list`

## Discord Output Format

✅ [App] Card — 1-line result (N files, verify: PASS/FAIL)
⏭️ Next: [App] Card | 🚫 Blocked: none (or 1-line reason)
No narration of tool calls, intermediate steps, or file-by-file recaps.
Keep `#general` updates under 8 lines total.
