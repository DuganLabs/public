# CI

`.github/workflows/ci.yml`. The repo is public, so standard runners cost $0.
Verify affected changes in an isolated worktree with built-app mocks and screenshots. PRs run affected checks without preview deployments. After merge, `Promote verified build` takes eligible artifacts directly from a successful first-attempt owner push to `main` into production. It checks the exact digest, serving-version pin, compatibility, production environment and rollback. Migrations, configuration, blocked targets and uncertain inputs retain independent review.

The private GreenPut marketing Worker is separate from the public waitlist and the portal app. Its owner release uses the retained marketing module. Copy edits inherit static files. For reviewed artwork, [the verifier](../tools/deploy/verify-marketing.mjs) pins the build and prior version, reads every file from the same Git source, and checks the old files before upload. Candidate and live pages must reference the new images and serve matching bytes. Rollback restores the previous version with its own files. Confirm the owner gateway still requires sign-in at both /site and /features.

For [GreenPut Sites](../docs/architecture/greenput-site-management.md#reviewed-connections-for-the-first-release), review the isolated 0028 and 062 rehearsal and the separate production schema run before connecting the two pinned Workers. The schema run ID is optional for ordinary promotion and never inferred by automatic promotion.

After the Sites pair and both connection checks, the [owner workflow](../docs/architecture/greenput-sites-editor.md) uses a separate schema scope. Run `rehearse-owner-0029-066-067` from current main against the existing synthetic stores. The production dispatch `apply-owner-0029-066-067` needs its own approval, the exact same-source rehearsal run and digest and current tenant Worker, API and portal version IDs in order. Both stores must match the reviewed baseline. The only additions are 0029 in dl-leads and 066 and 067 in GreenPut. Inputs are hash pinned. Expect no reviews, grants, subscriptions, proposals or releases. On partial application, stop and reconcile the recorded D1 bookmarks and ledger before any further write. Retain the additive schema on a code rollback. Never infer authority to edit or publish from successful schema verification.

For GreenPut 060–061, automatic promotion may exclude just those two SQL files from the cumulative diff after verifying a successful production apply on a main ancestor with unchanged schema inputs, its same-revision rehearsal, both migration hashes and the serving API database's current ledger, fields and triggers. Missing, expired or partial evidence keeps the migration hold. Other schema, billing, authorization and route changes retain their own checks. Release summaries link the matched apply run. Verify serving versions separately.

If main advances after the original 060–061 rehearsal, use `recheck-greenput-060-061` on current main with the original successful rehearsal run and digest from `886eb810`. This reads the synthetic store's schema and ledger only. It stops if they or the migration bytes differ. Use the successful current-revision check's own run and digest for the separately authorized production operation. Never replay DDL to refresh evidence.

When a change needs hosted isolation and the affected tenant Worker was already built, dispatch `Promote verified build` on `main` with target `gp-tenant-site-staging`, the current full main SHA, its successful first-attempt CI run ID, the `public-stage-<sha>` archive SHA-256, and the serving isolated staging version UUID. This uses the existing staging environment and lock, copies only the checked module, and verifies the isolated database binding, exposure, and anonymous display. A failed postcheck restores the pinned version only after revalidating its isolation and confirming this run still controls staging. Advancing `main` requires the next successful main artifact. The receipt records staging evidence. Production retains its own approval and release checks.

- **Triggers:**
  - PRs and pushes to `main`;
  - `workflow_dispatch`;
  - docs-only changes (`*.md` at root, `docs/`, `standards/`) are skipped.
- **verify (one job, one install):**
  - Nx Cloud decision;
  - public-repo guards (`tools/ci/guard.sh`, including check #13 `brand:build --check`, check #14 `brand-ui-guard.mjs`, check #15 `no-new-business-apps.mjs`, and check #16 `seed-all-domains.mjs --check` when deps are installed);
  - gitleaks on the new commits;
  - `node tools/repo-index/build.mjs --check` (`pnpm repo-index --check`) after install generates the untracked map from the exact checkout; validate deterministic output and retain it as a CI artifact;
  - `nx affected -t check test build` against the last green `main` (`nrwl/nx-set-shas`);
  - upload a single `dist-<sha>` artifact.
- **e2e** runs only when a project with an `e2e` target is affected. BaseNative E2E (`.github/workflows/basenative.yml`) runs `fullyParallel: true` across 4 shards (`--shard=1..4/4`) with SHA-pinned Playwright browser caching.
- **GreenPut nested browser checks:** preserve all existing required named jobs. A pull request may run only the affected ordinary-view journey plus the existing business/customer entry smoke, where a trusted exact base-commit selector proves the entire change set consists of eligible modified view files/marketing copy and harmless documentation. Marketing copy changes still run the full responsive contract; isolated view changes run the marketing/tenant homepage overflow and page-spine smoke. Anything unknown, new/deleted, shared, security-, identity-, payment-, provider-, schema-, dependency-, routing- or tooling-related uses the full browser suites. Main pushes and manual dispatches always run full suites against the exact artifact. Browser downloads use the pinned lockfile cache; install dependencies and all other checks remain.
- **Integrate, then release:** combine genuinely compatible, independently tested source slices on a single reviewed integration PR where possible. Do not merge a stream of new release-affecting commits ahead of its in-flight production candidate: the existing promoter requires the current exact trusted owner main commit, successful first-attempt CI, artifact digest, serving-version pin, compatible API and rollback. Continue preparing independent work, but let each selected release lane reach verification before superseding its candidate. Do not disable checks, loosen the promotion guard, or transfer artifacts via a workstation.

- **deploy plan** (`tools/deploy/plan.mjs`, a step at the end of verify): per app and per stage, skip the deploy when the built bundle is unchanged since the last successful deploy of that stage (see "Skip unchanged deploys" below).
- **Manual dispatch only** (`deploy-staging` then optionally `deploy-production`)
  - an affected-only matrix (minus unchanged apps) using the same artifact;
  - a release requires separate operator approval. A named GitHub environment alone does not establish that someone reviewed a release.
- **audit:** one post-deploy Lighthouse 13.6 job (including Agentic browsing), report-only.

## Skip unchanged deploys

`nx affected` is coarse: any edit to `libs/basenative` or `libs/greenput` (even a test) marks all 11 sites
affected. The deploy plan narrows that to what would really change on Cloudflare.

- **Fingerprint** (`tools/deploy/fingerprint.mjs`): sha256 over the artifact `deploy.json`
  points at (the Worker bundle, or the Pages output directory), the app's `wrangler.toml`,
  `deploy.json`, its D1 migrations and seed file, and `tools/deploy/deploy.sh`. Pages Functions
  random build ids are normalized so identical sources hash identically.
- **Record:** after a deploy step succeeds, the deploy job saves a one-line marker with
  `actions/cache/save`. The marker is the cache **key**:
  `deployed-v1__<stage>__<app>__<fingerprint>__<run>-<attempt>`. Next run, verify lists the
  newest main-branch key for each app and stage with the workflow's own `GITHUB_TOKEN`
  (`actions: read`). Same fingerprint means skip; staging and production are tracked
  separately. An expired marker makes an app eligible on a later authorized release.
- **Plan terminology** describes candidate selection only. A plan cannot authorize a release.
- **Safe default:** no record, a different fingerprint, an API error, a missing artifact, or
  any exception in the plan step selects deployment subject to the Pages hold below. Stages marked `blocked` in `deploy.json` are
  not in the matrices (they were no-ops).
- **Legacy matrix selection** requires a manual run on `main`. Set `release_revision` to the full lowercase commit SHA and `deploy_apps` to exact, unique, comma-separated Nx deployable names. Choose `staging` or `staging-and-production`. The latter can proceed to production in the same run without another prompt. Blocked stages remain excluded. Confirm the scope of migrations, seeds, runtime secrets and rollback before dispatch.
- **Check-only** is the default on every ref. Leave the other inputs empty and force off. A push can produce a plan and review artifacts but does not authorize the generic deployment jobs. Only the separately constrained verified-build promotion can consume eligible artifacts automatically. No commit message, label, marker expiry or repository variable grants release permission.
- **Overrides** such as `force_deploy` include unchanged bundles only inside an explicitly authorized release. A plan missing fingerprint records for selected deployments cannot release.
- **Not in the fingerprint:** secret values. A deploy is what re-pushes a Doppler-synced secret to a
  Worker (`docs/org/DOPPLER.md`), so after rotating a secret use `force_deploy` (or
  `push-runtime-secrets.sh`). Also use it after a manual `wrangler` deploy or a dashboard rollback.
- **Pull requests** run the plan as a preview only: the run summary lists which apps would
  deploy or skip. The post-deploy audit now covers only apps deployed to production in that run.
- **Changing it:** bump `FP_VERSION` in `fingerprint.mjs` to invalidate all records (new fingerprints on the next explicit release).
  Tests: `pnpm exec nx test deploy-tools`.

### T4BS Pages review hold

The ordinary job includes remote database and secret operations. When the raw plan
selects `t4bs-game`, [the planner](../tools/deploy/plan.mjs) removes it and any
co-selected `tenant-site-worker` from both automatic matrices and their marker keys,
even on a forced dispatch. Other apps keep their own selections. A planner exception
with the game in scope fails verification. A Worker-only run remains independent.
A main push that selects both for production retains the directly affected Worker's
offline product receipt alongside the game review. A game-only companion never
qualifies. Neither receipt authorizes deploying the game or changing bindings.
Reconcile every held selection before the next rollout. A green build can still
have pending changes in both environments.

Only an unforced main push against known game history with blocked game staging,
matching Worker records in both stages and no other affected apps gets the
`game-only` classification. Every manual dispatch requires reconciliation, even if both projects were named.
Any `reconcile` result requires investigation and a fresh, isolated run.
Neither result enables an upload to Pages.

For a held main build, retain `dist-<sha>` and the separate
`t4bs-review-<sha>-<attempt>` receipt within three days. Confirm both artifacts
belong to the same successful run. Independently verify the archive digest before
extracting into an empty directory. Review the hosted artifact, inventory, existing
bindings and deployment settings. On the same clean checkout, use a private JSON
record with the reviewed `commit`, `run` (run ID and attempt joined with a hyphen),
and raw lowercase SHA-256 values for `archive`, `tree`, `config` (game wrangler.toml)
and `manifest` (game deploy.json). Obtain the values independently of review.json.

```sh
node apps/t4bs/private/tests/pages-review.mjs prepare review.json independent.json archive.zip extracted fresh-output
```

This offline check only prepares a fresh directory containing the game config and
verified Pages files. Stop on any mismatch or incomplete run. Separately confirm
the actual production environment gate, authorized operator, current successful
deployment ID and rollback target, smoke checks and approval for the exact bytes.
Keep staging blocked. The standard job and its retry exceed a Pages-only decision.

## Meaningful tests and release evidence

A passing test must prove a behavior or invariant that matters to a user, not merely execute code. Choose the smallest deterministic test that can fail for the intended regression. For each changed capability, identify owner, risk, fixture and assertion; demonstrate the known failure before the fix and success after it where feasible. Prefer [small focused tests](https://abseil.io/resources/swe-book/html/ch11.html) and [fast feedback](https://dora.dev/capabilities/test-automation/).

- **API/domain owner:** assert actual request/response schema, business result and independent persisted postcondition; test boundary/invalid inputs, failure/retry/idempotency, and authorized vs unauthorized synthetic principals. Denied actions must leave records and side effects unchanged. Use seeded property tests for money/booking/state invariants. Execute real code with isolated in-memory/local storage and strict provider doubles; fail unexpected requests. A mocked endpoint returning its own fixture is not a verified contract. Use an actual consumer and provider replay or a local API integration, with [OpenAPI](https://spec.openapis.org/oas/latest.html) for schema and [Pact](https://docs.pact.io/implementation_guides/javascript/docs/provider) where deployable consumers/providers are separate. No private records, live credentials, or provider calls in ordinary tests.
- **BaseNative owner:** one real-browser contract per shared component family across relevant populated, empty, loading, error, disabled/destructive and open states. Check accessible names, native keyboard/focus, touch controls, SVG, paired computed light/dark colors, 320 CSS-pixel reflow and 200% text; normal text contrast at least 4.5:1, controls meet the 44px DuganLabs product target and the applicable [WCAG 2.2](https://www.w3.org/TR/WCAG22/) criteria. Never hide actual user state to pass layout checks.
- **Product owner:** at least one decisive populated journey per changed capability: perform the real action, assert the visible outcome and independent API/storage result when applicable. Prefer roles/labels and retrying assertions; no blanket success mocks, arbitrary waits, screenshot-only success, or heading/body/URL-only tests as proof of workflow. Retain intentional visual baselines on pinned browser/OS; capture failure traces and targeted visual changes, not every trivial transition. [Playwright](https://playwright.dev/docs/best-practices) and [visual comparisons](https://playwright.dev/docs/test-snapshots).
- **CI/release owner:** local affected check/test/build plus focused browser regression; target <=60s for a narrow local slice and p95 <10min for hosted actionable feedback, not at expense of safety. Pin tools/fixtures and cache only deterministic tasks with complete inputs/outputs ([Nx](https://nx.dev/docs/features/cache-task-results)). PRs run affected, risk-weighted journeys (populated mobile dark + desktop light by default; add 320px/text resize, tablet/WebKit or error/picker states when changed). Portfolio smoke on broad shared framework/routing changes or approved periodic runs; full currently required release matrices are run against the selected artifact once, not duplicated for individual cards. Retain all critical exact host/role/data isolation, CSP, protected review, compiled artifact digest/config and rollback proofs; reject missing, incomplete or mixed receipts before credentials. Preserve T776656 criteria until explicitly revised. No scope/flag changes to make tests pass. One final physical operator production acceptance for approved release, including actual iOS browser keyboard/nav/passkeys and populated operator workflows; do not claim device proof from emulation.
- **Review test utility:** benchmark 10 comparable PRs before/after using p50/p95 feedback, runner minutes/cache hits, same-tree flakes/retries, escaped user-impact defects by severity, lead time and rollback/rework. Aim for 30% lower median wait/compute with no increase in escaped critical defects or release-gate omissions. Track unique regression assertions/owner/runtime; remove redundant weak tests only when stronger equivalent proof is present. Do not optimize test/screenshot counts. [DORA metrics](https://dora.dev/guides/dora-metrics/).

Initial consolidation: replace GreenPut e2e/src/chat.spec.ts's three body/URL/heading checks with existing populated chat-mobile.spec.ts coverage (keep any unique smoke); make contracts/consumer/generate-pacts.spec.ts exercise actual typed client and provider instead of self-confirming MSW fixtures; retain focused portal and T4BS operator flow assertions and consolidate duplicate formatting/screenshots into shared components. These are candidates to verify, not permission to delete existing checks blindly. The GreenPut workflow currently repeats Playwright Chromium and OS-dependency installation in five jobs. Measure actual per-job setup time and runner minutes; evaluate a version-pinned official Playwright image or consolidation of compatible browser jobs against the current baseline. A long pending job is not itself an install-duration measurement. Keep exact browser/platform version and complete input/output cache identity; do not introduce blind caches or alter the workflow until equivalent evidence and savings are demonstrated.
## Local verify (Mac mini / Tower)

Before opening a PR, run the same cheap checks CI will run, including the repo index:

```bash
bash tools/ci/guard.sh
pnpm repo-index --check
pnpm exec nx affected -t check test build
```

Regenerate the index after adding a project, route, secret name, or shared entry point: `pnpm repo-index`.

### Nx MCP for AI Coding Agents
Configured via `npx nx configure-ai-agents --agents gemini opencode --no-interactive` (PR `#514`):
- `.gemini/settings.json` registers `nx-mcp` (`npx nx mcp`) with `contextFileName: "AGENTS.md"`.
- `opencode.json` registers `nx-mcp` for OpenCode.
- `AGENTS.md` carries the managed Nx guidelines block so agents query the project graph, affected sets, targets, and Nx docs instead of manual grepping.

## Nx Cloud (Team plan: $29/mo with a $29 usage credit; $19 per extra contributor)
A contributor is any **commit author** of a CI pipeline execution, bots included. So:
- The cache is used only when the head commit author equals repo variable
  `NX_CLOUD_AUTHOR_EMAIL` (the owner noreply identity, `23459839+warrendugan@users.noreply.github.com`) **and** the actor is not a `[bot]`.
  Otherwise `NX_NO_CLOUD=true` and the token is never exposed to the step.
- Agents commit as the owner identity (AGENTS.md rule 3).
- Dependabot PRs run without Nx Cloud (local cache only; small, so cheap).
- Docs-only changes do not run CI at all.
- Fork PRs get no secrets, so Nx Cloud is off.
- Not yet connected: `nxCloudId` is added to `nx.json` when Warren approves the plan.

## main is protected

- Nobody pushes to `main`. A repository ruleset requires a pull request and a passing `verify` check; force pushes and deleting `main` are blocked, with no bypass.
- Flow for every change: branch, pull request, all checks green, merge. Agents merge only their own PRs (branch inside this repo, author `warrendugan`); fork and outside-contributor PRs are never merged by agents.
- Docs-only PRs (paths `ci.yml` ignores) get their `verify` from `.github/workflows/docs-verify.yml`. Keep its path list identical to `ci.yml`'s `paths-ignore`.

## PM proof on merge

`.github/workflows/pm-merge.yml`. When a pull request merges to `main` and its body has a line `PM: <app>/<T#|F#>` (a title that starts with that token counts too), this workflow opens one follow-up pull request. That pull request rewrites only the named card or brief file to set `pr:` or `prs:` (the generated board files are not committed, so it cannot conflict), then squash-merges once `verify` is green. It does not push to `main`. It uses only `GITHUB_TOKEN`. The follow-up title, body, commit message and diff contain no `PM:` line. The card's column does not change.
