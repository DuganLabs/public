# AGENTS.md: rules for every agent working in this repo

This monorepo is the single home of every DuganLabs domain (`apps/<domain>`),
the shared libraries, the standards, and the control plane.

## Start here
- **This repository is PUBLIC.** Read `standards/public-repo.md` before your first commit.
- **Read `repo-index/README.md` first** before searching or editing, then
  generate the local index if needed with `pnpm repo-index` and read `repo-index/INDEX.md`.
  Root install generates it. Detail: `repo-index/index.json`, `repo-index/symbols.tsv`, sub-indexes.
  Never commit these derived views; CI generates and independently checks them.
- **Design system knowledge base:** `docs/design-system/README.md` (iOS-foundation BaseNative tokens, posture, components, and modern web guidance).
- Find Apple design references by topic in [BaseNative component guidance](docs/design-system/components-and-behaviors.md#apple-human-interface-guidelines). [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/).
- `CLAUDE.md` points here; this file is the single source of agent rules.

## Repo map
| Path | What |
|---|---|
| `repo-index/` | Generated map: `INDEX.md`, sub-indexes, `index.json`, `symbols.tsv`. |
| `apps/<domain>/` | One per domain, a GreenPut tenant: `content.json`, `src/index.js` (`createTenant`, owner `/pm` board), `wrangler.toml`, `deploy.json`, `pm/`. |
| `apps/basenative-framework/` | BaseNative design system and runtime (`@basenative/*`). |
| `libs/basenative/` | BaseNative UI and runtime for every site; owner login in `src/auth/` (protected). Never imports GreenPut (ADR 0008). |
| `libs/greenput/` | GreenPut tenant hosting: `createTenant`, `/api/lead`, consent, billing. |
| `libs/pm/` | TPM + SEM kit: boards, briefs, lifecycle FSM, `/pm` page. See `docs/agentic/pm.md`. |
| `services/leads/` | `dl-leads` Worker + D1, the one lead store (via `LEADS` binding only). |
| `tools/` | `ci/` (guard.sh, protected paths), `deploy/`, `pm/`, `repo-index/`, `secrets/`, `brand/`, `audit/`, `scripts/`. |
| `infra/cloudflare/` | Terraform: Access, Turnstile, D1. Applied only with Warren's yes. |
| `pm/` | `EPICS.md` (cross-app epics) and shared briefs. |
| `docs/` | ADRs (`docs/adr/`), architecture specs, PM design, onboarding. |
| `standards/` | Design, accessibility, web platform, CI, deploy, secrets, public repo. |

## DuganLabs AI Org Structure
Warren Dugan (Owner) -> Chief (CEO & COO) -> Executive Office
(CAO, CTO, CGO, CFO, CDO, CIO) -> Middle Management (TPM, SEM) -> subagents.

- **Owner:** Warren Dugan. Communicates only with Chief.
  Only outside contributors' PRs go to Warren.
- **Chief (CEO & COO):** speaks for Warren on DuganLabs work and sets priorities.
- **Executive Office:** CAO (architecture, specs/ADRs), CTO (infra, Cloudflare,
  lead monitoring), CGO (growth, SEO, AEO), CFO (finance, read-only),
  CDO (design, accessibility, brand QA), CIO (usage, model routing).
- **Middle Management:** TPM (briefs, priorities, acceptance criteria, grooming);
  SEM (cards, PRs, CI, merges, deploys, live verification).

## Non-Negotiable Architecture Rules (Warren, 2026-12-19)
1. **100% BaseNative across every page of every domain and subdomain.**
   Every page of all 11 domains and every subdomain (`www`, `private.*`,
   owner hubs, portals, apps, docs) renders strictly from BaseNative
   (`libs/basenative/`). Zero custom UI, one-off CSS or themes outside it.
   One domain brand config drives `www` and all subdomains. Missing patterns
   are built inside BaseNative. See ADR `0011` and
   `docs/architecture/basenative-unification.md`.
2. **Zero new `apps/<business>/` folders to onboard GreenPut businesses.**
   GreenPut holds business configuration as data and generates the entire
   customer web property through the BaseNative declarative builder.
   BaseNative never imports GreenPut. See ADR `0008`, ADR `0012` and
   `docs/architecture/basenative-builder-greenput-generator.md`.
   The legacy `new-app.mjs` scaffold is frozen for new GreenPut businesses.

## PM Job Boards
- **Sources:** `pm/EPICS.md` and `apps/<product>/pm/` (`product.md`,
  `cards/<ID>.md`, `briefs/F#-slug.md`). Root `TASKS.md` is retired.
- **Generated views:** `node tools/pm/sync.mjs` writes uncommitted `BOARD.md`
  files and `pm.generated.js`. Check: `node tools/pm/sync.mjs --check`.
  Tests: `node --test libs/pm/test/model.test.mjs`.
- **Live boards:** `https://private.<domain>/pm` (owner login).
- **Transitions** follow the `libs/pm` state machine and the CI board check.
- **Active epics:** `E16` (100% BaseNative) and `E17` (zero new app folders
  for GreenPut businesses), with ADRs `0011`-`0012`. Cards live on the boards.

## Guardrails
1. **Secrets:** Doppler project `duganlabs` only. No secrets or personal data
   in the repo, tests, fixtures, docs, CI logs or commits (`tools/ci/guard.sh`,
   gitleaks). Worker secrets: `tools/deploy/push-runtime-secrets.sh`.
2. **Plaid is runtime-only** (`standards/secrets-doppler.md`).
3. **Commit identity:** `Warren Dugan <23459839+warrendugan@users.noreply.github.com>`.
4. **Merges:** `main` is PR-only; merge your own PRs only on green CI.
   Never merge an outside contributor's PR.
5. **Warren's explicit yes** is needed for production approval, `terraform apply`,
   DNS, Access, Doppler, deleting data, outgoing messages, and deploying a site
   whose `deploy.json` stage is `blocked`. Owner-operated same-repository PRs need green CI.
   Other protected changes need an owner review on the current commit.
   Neither a PR nor a review authorizes release.
6. **Show it before you ship it:** check desktop and mobile, light and dark
   (`standards/feedback.md`).
7. **Don't invent facts.** Unknowns stay `status: todo`.

## Keep each PR tidy

- Update the canonical documentation and link to it from entry points.
- Reuse or extend shared components. In the same PR, remove superseded code,
  fixtures, stale instructions, obsolete cards or dead tools after checking
  callers, dependencies and coverage. Keep required records and distinct regression proof.
- Use Nx affected and the smallest meaningful checks for the changed behavior.
  Merge through a PR. Main CI builds the affected release artifact once for
  automatic promotion to eligible targets under the existing approval, security
  and rollback rules in [standards/ci.md](standards/ci.md).

## Toolchain
Node 26.14.0 (`.nvmrc`) and pnpm 12.26.0 (`packageManager`).

```bash
pnpm install                                  # also runs node tools/pm/sync.mjs
pnpm exec nx affected -t check test build     # what changed
bash tools/ci/guard.sh                        # public-repo guards
node tools/pm/sync.mjs --check                # PM boards valid
pnpm repo-index --check                       # repo index current
```

**Browser support:** Baseline Widely available. Newer features only as
progressive enhancement or with a fallback (`standards/web-platform.md`).

## Local models (Ollama)
Use local models on the Windows Tower and the Mac mini
for routine work. Default to `gemma4` for agent work unless a brief justifies
another model. Treat local output as a draft: verify with `git diff --stat`
or the tests. Never send secrets or personal data to any model.


<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

## General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax


<!-- nx configuration end-->
