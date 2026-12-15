# ADR 0009 — Monorepo layout and naming rules

- Status: **proposed** (needs Chief's sign-off before F27 starts; three decisions below are open)
- Date: 2026-12-15
- Owner: SEM (brief F26, epic E12; card duganlabs/T39)
- Related: ADR 0007 (public monorepo control plane), ADR 0008 (BaseNative / GreenPut boundary), duganlabs briefs F26 (this ADR), F27 (path moves), F28 (tooling and CI check), F29 (Worker renames), F30 (libs/greenput)
- Amends: ADR 0007 decision 1 ("every domain lives as `apps/<domain>`") once this ADR is accepted. ADR 0007 and ADR 0008 get a pointer to this ADR on acceptance; ADR 0008 only after T62 merges, because T62 is still editing around it.

## Context

Each product is spread over sibling directories under `apps/`: `greenput` and `greenput-platform`, `duganlabs` and `duganlabs-private`, `pendingbusiness` and `pendingbusiness-app`, `t4bs` and `t4bs-game`, `warrendugan` and `warrendugan-private`, `basenative` and `basenative-framework`. Single-site products are `boxsized`, `hipowerinc`, `theduganhouse`, `visitnorthwood` and `warrenmd`. Nx project names, directory names and Worker names follow different patterns, so nobody can guess one from another:

- Worker names use `dl-` for most sites, `gp-` for hipowerinc only, and no prefix for the private apps and the GreenPut deployables (`t4bs`, `pending-business`, `greenput-api`, `greenput-brand`, `greenput-marketing`, `greenput-tenant`, `duganlabs-private`, `warrendugan-private`).
- Renaming a live Worker creates a new Worker. Routes, service bindings (every site's `LEADS` binding points at `dl-leads`), D1 bindings, Doppler configs, secrets-push targets and `deploy.json` targets all have to follow. Pages projects cannot be renamed at all.
- ADR 0008 created `libs/basenative` (`@duganlabs/basenative`, Nx project `basenative-kit`) and `libs/greenput` (`@duganlabs/greenput`, Nx project `greenput-kit`). Brief F26 wanted the BaseNative framework (`apps/basenative-framework`, a nested workspace with 45 packages named `@basenative/*`) at `libs/basenative`. That path is taken.
- ADR 0008 decision 5 deferred the `dl-*` to `gp-*` Worker renames to F29. The owner direction recorded in F26 is the opposite: no prefix at all.

### What is already done on main

| Done by | What |
|---|---|
| #141 (2026-12-06, E12 slice 1) | `services/leads` (was `apps/leads`), `apps/duganlabs/www`, `apps/duganlabs/private` with its `worker/`, `pages/` and `tests/`; `tools/deploy/app-dir.mjs` resolves an app name to its directory. Path only, no live renames. |
| ADR 0008 P0 (#165) | The BaseNative / GreenPut boundary ADR. |
| ADR 0008 P1 (#166) | `libs/basenative` and `libs/greenput` exist; the one-way boundary check target is on `basenative-kit`. |
| ADR 0008 P2 to P5c (#167, #168, #169, #170, #178, #174) | All 11 sites run on `createTenant`; shared UI, runtime and owner login live in `libs/basenative`; lead, consent, billing and subscribe code live in `libs/greenput`. |
| ADR 0008 P6 part 1 (#210, T57) | Every importer of the retired coming-soon shim repointed. |
| ADR 0008 P6 part 2 (T62) | In progress by another helper: deletes the retired coming-soon shim. This ADR does not touch T62's files. |
| ADR 0008 P7 | Not started. It converges `apps/greenput-platform` and `@basenative/*` with the libs and needs its own ADR. |

## Decision

1. **No TLD in folder names.** A folder name has no dot, no TLD and no hyphenated TLD (`example.com` becomes `apps/example/…`, never `apps/example-com`). Names are lowercase words joined by hyphens.
2. **Paths mirror the URL.** `apps/<domain-stem>/<subdomain>`, with `www` for the apex and `private` for `private.<domain>`. `apps/greenput/api` serves `api.greenput.com`.
3. **Each domain keeps its board at `apps/<domain-stem>/pm`.** `node tools/scripts/new-app.mjs` scaffolds `apps/<domain-stem>/www` plus `apps/<domain-stem>/pm` (F28).
4. **Library code has two framework roots, `libs/basenative` and `libs/greenput`.** `libs/basenative` is UI, design system, runtime and owner login. `libs/greenput` is lead flows, consent, email subscribe, billing and hosting. The coming-soon shim is retired (T62), not a third root. `libs/pm` stays as the repo's board and brief kit, `services/leads` as the leads Worker. The coming-soon and pm decisions are therefore: coming-soon is deleted, pm stays.
5. **GreenPut depends on BaseNative one way only.** `libs/greenput` may import `libs/basenative`, never the reverse. ADR 0008 enforces it with the `check` target on `basenative-kit` because the repo has no root ESLint config. F28 and F30 want an Nx module-boundary lint on the `scope:basenative` and `scope:greenput` tags, which both kit projects already carry. Resolution: keep the `check` target until the tag lint exists and passes the same fixtures, then remove the target in the same PR. Neither replaces the other earlier.
6. **Nx names are checkable.** For `apps/<stem>/<sub>` the project name is `<stem>-<sub>`; for `apps/<stem>/<sub>/<part>` it is `<stem>-<sub>-<part>`; for `libs/<name>` and `services/<name>` it is `<name>`. `tools/*` projects are exempt (E2). The rule is implemented in `tools/deploy/layout-check.mjs` (`expectedName`, `checkNames`) and unit-tested; F28 runs `node tools/deploy/layout-check.mjs --names` in CI. `--repo` checks that every project, Worker, Pages project and directory is in the map below; `--map` checks the map itself.
7. **Worker and Pages names equal the Nx project name** (staging adds `-staging`). No `dl-` or `gp-` prefix (decision D2 below). Billing is a `billing:greenput` tag in the project's `project.json`, not a name prefix. F26 said billing sits in `deploy.json`; it does not, the tag is in `apps/hipowerinc/project.json`.
8. **Every mapping is tagged.** `path-only` changes a directory or an Nx name and nothing else. `live` changes a Worker name, route, service or D1 binding, Doppler config, secrets-push target or `deploy.json` target, or creates a Pages project. The tag is derived by the checker (`validateMap`): every Worker and Pages row is `live`, every directory and Nx row is `path-only`.
9. **Ordering rule for GreenPut.** Today `apps/greenput/brand/` is the site's generated brand-asset folder (10 files, written by `pnpm brand:build`). When `apps/greenput` moves to `apps/greenput/www` (T41) it moves to `apps/greenput/www/brand`. Only then can `apps/greenput/brand` exist as the deployable that serves `brand.greenput.com` (P7). The same holds for the other four deployables.

## Open decisions

The ADR stays proposed until these are answered. The recommendation is mine; none of them is picked for the owner.

### D1. The `libs/basenative` name collision (needs Chief, then the TPM updates T40)

`apps/basenative-framework` is a nested workspace with its own Nx root, its own lockfile story and 45 packages (`apps/basenative-framework/workspace/packages/*/package.json`, all named `@basenative/*`). F26 and card T40 say to move it to `libs/basenative`, which ADR 0008 P1 already used for `@duganlabs/basenative`.

| Option | What happens | Tag | Cost |
|---|---|---|---|
| A (recommended) | `apps/basenative-framework` becomes `libs/basenative-framework`. It is parked there until P7, which decides what is merged into `libs/basenative`. | path-only | Names stay distinct (`basenative-kit` vs `basenative-framework`). T40 needs its title and path edited. |
| B | Merge the framework packages into `libs/basenative/packages` now. | path-only for the move, but not safely path-only for imports | Blocked by P7: the two trees have duplicate code (`apps/greenput-platform` carries its own copies of `auth-webauthn` and `fetch`). Two workspaces and two lockfile rules inside one lib. |
| C | Leave it in `apps/` as `apps/basenative-framework` and make F26 say so. | none | Breaks the "apps are deployables, libs are code" reading; the only library left in `apps/`. |

### D2. Worker prefix

| Option | What happens | Cost |
|---|---|---|
| A (recommended) | No prefix: `dl-duganlabs` becomes `duganlabs-www` (F26's direction). Each rename in F29 is a separate card and can be skipped without breaking the path work. | 11 live Worker renames, new Workers beside old ones, T50 to T52 blue/green. |
| B | `gp-<stem>` for every site, as ADR 0008 decision 5 anticipated. | 10 live renames anyway, and the name still differs from the Nx project. |
| C | No live renames at all; keep the current Worker names and list them as exceptions. | Mapping rule stops at the repo boundary: Worker, Nx and path names keep differing. |

### D3. The leads Worker

`dl-leads` is the one name every site binds to. Option A (recommended): rename to `leads` (matches `services/leads` and the Nx project `leads`), staging `leads-staging`, D1 databases `dl-leads` and `dl-leads-staging` never renamed (T49). Option B: leave `dl-leads` and list it as an exception. Option C: rename later, after the 11 site Workers (it is the highest-risk binding).

### Sign-off

- Chief's sign-off on this ADR (AC6 of F26): **pending**. F27 does not start until it is recorded here with the decisions for D1 to D3.

## Mapping tables

Generated from `docs/adr/0009-layout-map.json` by `node tools/deploy/layout-check.mjs --markdown` and compared with it by a unit test. Each row is tagged `path-only` or `live`. Status values: `done` (already on main), `pending` (a follow-up card does it), `deferred` (waits for the P7 ADR), `retire` (deleted), `decision` (waits on D1 or D3), `exception` (listed below).

<!-- layout-map:begin -->
#### Directories

| From | To | Tag | Status | Card | Note |
|---|---|---|---|---|---|
| `apps/basenative` | `apps/basenative/www` | path-only | pending | T46 |  |
| `apps/boxsized` | `apps/boxsized/www` | path-only | pending | T46 |  |
| `apps/greenput` | `apps/greenput/www` | path-only | pending | T41 |  |
| `apps/hipowerinc` | `apps/hipowerinc/www` | path-only | pending | T46 |  |
| `apps/pendingbusiness` | `apps/pendingbusiness/www` | path-only | pending | T43 |  |
| `apps/t4bs` | `apps/t4bs/www` | path-only | pending | T44 |  |
| `apps/theduganhouse` | `apps/theduganhouse/www` | path-only | pending | T46 |  |
| `apps/visitnorthwood` | `apps/visitnorthwood/www` | path-only | pending | T46 |  |
| `apps/warrendugan` | `apps/warrendugan/www` | path-only | pending | T45 |  |
| `apps/warrenmd` | `apps/warrenmd/www` | path-only | pending | T46 |  |
| `apps/duganlabs/www` | same | path-only | done | T42 | Moved by #141 (T42). |
| `apps/duganlabs/private` | same | path-only | done | T42 | Moved by #141 (T42). Holds worker/, pages/ and tests/. |
| `apps/pendingbusiness-app` | `apps/pendingbusiness/private` | path-only | pending | T43 | Nested workspace (site, core, worker) moves as one unit. |
| `apps/t4bs-game` | `apps/t4bs/private` | path-only | pending | T44 | Keeps its own npm lockfile (pnpm-workspace.yaml excludes it). |
| `apps/warrendugan-private` | `apps/warrendugan/private` | path-only | pending | T45 |  |
| `apps/greenput-platform/workspace/apps/api` | `apps/greenput/api` | path-only | deferred | T41 | Serves api.greenput.com. Moving it out of the nested workspace waits for the P7 ADR (it imports the workspace libs). |
| `apps/greenput-platform/workspace/apps/platform` | `apps/greenput/app` | path-only | deferred | T41 | Serves app.greenput.com. Moving it out of the nested workspace waits for the P7 ADR (it imports the workspace libs). |
| `apps/greenput-platform/workspace/apps/brand-assets` | `apps/greenput/brand` | path-only | deferred | T41 | Serves brand.greenput.com. Moving it out of the nested workspace waits for the P7 ADR (it imports the workspace libs). |
| `apps/greenput-platform/workspace/apps/marketing` | `apps/greenput/marketing` | path-only | deferred | T41 | Serves no hostname of its own; reached through the dl-greenput service binding. Moving it out of the nested workspace waits for the P7 ADR (it imports the workspace libs). |
| `apps/greenput-platform/workspace/apps/tenant-site` | `apps/greenput/tenant` | path-only | deferred | T41 | Serves demo.greenput.com and *.greenput.com. Moving it out of the nested workspace waits for the P7 ADR (it imports the workspace libs). |
| `apps/greenput-platform/workspace/e2e` | `apps/greenput/e2e` | path-only | deferred | T41 | Nested workspace e2e project; follows the P7 ADR. |
| `apps/greenput-platform/workspace/libs/shared/consent` | `libs/greenput` | path-only | deferred | T54 | Reusable framework code (F30). Moves only after the P7 ADR; libs/greenput already holds the tenant-side consent code. |
| `apps/greenput-platform/workspace/libs/shared/design` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/documents` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/models` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/notifications` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/pricing` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/scheduling` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/testing` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/utils` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/shared/validators` | same | path-only | deferred | T54 | Stays in the nested workspace until the P7 ADR decides where it lives. |
| `apps/greenput-platform/workspace/libs/basenative/auth-webauthn` | `libs/basenative` | path-only | deferred | T54 | Duplicate of BaseNative code; converges into libs/basenative in P7 (ADR 0008). |
| `apps/greenput-platform/workspace/libs/basenative/fetch` | `libs/basenative` | path-only | deferred | T54 | Duplicate of BaseNative code; converges into libs/basenative in P7 (ADR 0008). |
| `services/leads` | same | path-only | done | T40 | Moved by #141 (T40, leads half). |
| `libs/basenative` | same | path-only | done |  | Created by ADR 0008 P1 (#166). |
| `libs/greenput` | same | path-only | done |  | Created by ADR 0008 P1 (#166). |
| `retired coming-soon shim` | same | path-only | retire | T62 | Shim since ADR 0008 P2. Importers repointed by T57 (#210); T62 deleted it. Not a third long-term root. |
| `libs/pm` | same | path-only | done |  | Stays: the TPM/SEM board and brief kit, not a product framework. |
| `apps/basenative-framework` | `libs/basenative-framework` | path-only | decision | T40 | Open decision D1 (recommended target). 45 @basenative/* npm packages; npm names unchanged. |
| `tools/*` | same | path-only | done |  | Unchanged (audit, brand, ci, deploy, nx, pm, repo-index, scripts, secrets, synthetic). |
| `apps/<stem>/pm` | same | path-only | done |  | All 11 boards already sit at apps/<stem>/pm. |
| `apps/duganlabs/private/worker` | same | path-only | done | T42 | Moved with its parent by #141 (T42). |
| `apps/duganlabs/private/pages` | same | path-only | done | T42 | Moved with its parent by #141 (T42). |
| `apps/greenput-platform` | same | path-only | deferred | T41 | Shell project plus the workspace remainder (libs, e2e, scripts) stay until the P7 ADR dismantles the workspace. |

#### Nx projects

| From | To | Tag | Status | Card | Note |
|---|---|---|---|---|---|
| `basenative` | `basenative-www` | path-only | pending | T47 |  |
| `boxsized` | `boxsized-www` | path-only | pending | T47 |  |
| `greenput` | `greenput-www` | path-only | pending | T47 |  |
| `hipowerinc` | `hipowerinc-www` | path-only | pending | T47 |  |
| `pendingbusiness` | `pendingbusiness-www` | path-only | pending | T47 |  |
| `t4bs` | `t4bs-www` | path-only | pending | T47 |  |
| `theduganhouse` | `theduganhouse-www` | path-only | pending | T47 |  |
| `visitnorthwood` | `visitnorthwood-www` | path-only | pending | T47 |  |
| `warrendugan` | `warrendugan-www` | path-only | pending | T47 |  |
| `warrenmd` | `warrenmd-www` | path-only | pending | T47 |  |
| `duganlabs` | `duganlabs-www` | path-only | pending | T47 |  |
| `duganlabs-private` | same | path-only | done |  | Already matches. |
| `duganlabs-worker` | `duganlabs-private-worker` | path-only | pending | T47 | Package name of apps/duganlabs/private/worker (no project.json; Nx infers it from package.json). |
| `duganlabs-pages` | `duganlabs-private-pages` | path-only | pending | T47 | Package name of apps/duganlabs/private/pages (static assets for the private Worker, not a Cloudflare Pages project). |
| `pendingbusiness-app` | `pendingbusiness-private` | path-only | pending | T47 |  |
| `t4bs-game` | `t4bs-private` | path-only | pending | T47 |  |
| `warrendugan-private` | same | path-only | done |  | Already matches. |
| `api` | `greenput-api` | path-only | deferred | T41 | Nested workspace project; the rule applies once it joins the root graph (after the P7 ADR). |
| `platform` | `greenput-app` | path-only | deferred | T41 | Nested workspace project; the rule applies once it joins the root graph (after the P7 ADR). |
| `brand-assets` | `greenput-brand` | path-only | deferred | T41 | Nested workspace project; the rule applies once it joins the root graph (after the P7 ADR). |
| `marketing` | `greenput-marketing` | path-only | deferred | T41 | Nested workspace project; the rule applies once it joins the root graph (after the P7 ADR). |
| `tenant-site` | `greenput-tenant` | path-only | deferred | T41 | Nested workspace project; the rule applies once it joins the root graph (after the P7 ADR). |
| `greenput-platform` | same | path-only | retire | T41 | Root-graph shell project for the nested workspace; retired when the workspace is dismantled (P7 ADR). |
| `leads` | same | path-only | done |  | Already matches the rule for services/<name>. |
| `basenative-kit` | `basenative` | path-only | pending | T47 | Transitional name until the site project basenative is renamed to basenative-www (E4). Tag scope:basenative. |
| `greenput-kit` | `greenput` | path-only | pending | T47 | Transitional name until the site project greenput is renamed to greenput-www (E4). Tag scope:greenput. |
| `coming-soon` | same | path-only | retire | T62 | Dropped with the directory by T62. |
| `pm` | same | path-only | done |  | Already matches. |
| `basenative-framework` | same | path-only | decision | T40 | Unchanged under the recommended D1 option; its inner projects keep their names (nested workspace, E5). |
| `audit` | same | path-only | exception |  | Exception E2: tools/* projects are exempt from the Nx rule. |
| `deploy-tools` | same | path-only | exception |  | Exception E2: tools/* projects are exempt from the Nx rule. |

#### Workers

| From | To | Tag | Status | Card | Note |
|---|---|---|---|---|---|
| `dl-basenative` | `basenative-www` | live | pending | T50 | Staging: dl-basenative-staging becomes basenative-www-staging. |
| `dl-boxsized` | `boxsized-www` | live | pending | T50 | Staging: dl-boxsized-staging becomes boxsized-www-staging. |
| `dl-greenput` | `greenput-www` | live | pending | T50 | Staging: dl-greenput-staging becomes greenput-www-staging. |
| `gp-hipowerinc` | `hipowerinc-www` | live | pending | T50 | Billing is the project.json tag billing:greenput, not the Worker name. Staging: gp-hipowerinc-staging becomes hipowerinc-www-staging. |
| `dl-pendingbusiness` | `pendingbusiness-www` | live | pending | T50 | Staging: dl-pendingbusiness-staging becomes pendingbusiness-www-staging. |
| `dl-t4bs` | `t4bs-www` | live | pending | T50 | Staging: dl-t4bs-staging becomes t4bs-www-staging. |
| `dl-theduganhouse` | `theduganhouse-www` | live | pending | T50 | Staging: dl-theduganhouse-staging becomes theduganhouse-www-staging. |
| `dl-visitnorthwood` | `visitnorthwood-www` | live | pending | T50 | Staging: dl-visitnorthwood-staging becomes visitnorthwood-www-staging. |
| `dl-warrendugan` | `warrendugan-www` | live | pending | T50 | Staging: dl-warrendugan-staging becomes warrendugan-www-staging. |
| `dl-warrenmd` | `warrenmd-www` | live | pending | T50 | Staging: dl-warrenmd-staging becomes warrenmd-www-staging. |
| `dl-duganlabs` | `duganlabs-www` | live | pending | T50 | Staging: dl-duganlabs-staging becomes duganlabs-www-staging. |
| `duganlabs-private` | same | live | done |  | Already matches. |
| `pending-business` | same | live | exception |  | Exception E1: Plaid key material is bound to this Worker name and the unsynced Doppler config prd_pending_business. |
| `warrendugan-private` | same | live | done |  | Already matches. |
| `greenput-api` | same | live | done |  | Already matches. |
| `greenput-brand` | same | live | done |  | Already matches. |
| `greenput-marketing` | same | live | done |  | Already matches. |
| `greenput-tenant` | same | live | done |  | Already matches. |
| `dl-leads` | `leads` | live | decision | T49 | Open decision D3. Staging dl-leads-staging becomes leads-staging. D1 databases dl-leads and dl-leads-staging are never renamed. |
| `basenative-worker` | same | live | exception |  | Exception E3: example wrangler.toml under apps/basenative-framework/workspace/examples; no workflow deploys it. |

#### Pages projects

| From | To | Tag | Status | Card | Note |
|---|---|---|---|---|---|
| `t4bs` | `t4bs-private` | live | pending | T51 | Pages projects cannot be renamed; a new project is created beside the old one. Serves private.t4bs.com. |
| `greenput-app` | same | live | done |  | Already matches (app.greenput.com). Staging greenput-app-staging also matches. |
| `basenative` | `basenative-docs` | live | pending | T51 | Deployed by .github/workflows/basenative.yml (--project-name basenative); the workflow's URL is basenative-docs.pages.dev. T48 confirms the live name before any rename. |
<!-- layout-map:end -->

## Exceptions

| Id | Item | Reason |
|---|---|---|
| E1 | Worker pending-business, Doppler config prd_pending_business | Plaid key material (PLAID_CREDENTIALS_KEKS) is set only on this Worker and lives in an unsynced Doppler config (ADR 0007, docs/PLAID-SECRETS.md, docs/org/DOPPLER.md). Chief's 2026-12-05 Plaid decision, recorded in brief F26. The directory and Nx project still follow the rule. |
| E2 | tools/* projects (audit, deploy-tools) | Internal tooling, not products; they have no domain stem. |
| E3 | Worker basenative-worker (example config) | An example wrangler.toml shipped inside the BaseNative framework workspace; no workflow deploys it, so there is nothing live to rename. |
| E4 | Nx projects basenative-kit and greenput-kit | The -kit suffix avoids a clash with the site projects basenative and greenput. Each library takes its directory name (basenative, greenput) when its site project is renamed to <stem>-www. |
| E5 | Projects inside nested workspaces (basenative-framework, greenput-platform, pendingbusiness-app) | Each nested workspace has its own Nx root and its own names; the rule applies to the root graph. Nested apps that leave a workspace (greenput api, app, brand, marketing, tenant) follow the rule when they join the root graph. |

## Consequences

- One rule gives path, Nx name, Worker name and hostname from the domain and subdomain. A script checks the Nx and path part; the Worker part is checked once F29 lands.
- Path-only rows are reversible with a git revert. Live rows are not: each needs blue/green, a rollback plan and the owner's yes before the old Worker is deleted (T48 inventories live names first).
- ADR 0008's one-way boundary stays enforced throughout; the tag lint replaces the check target only after it passes the same fixtures.
- Mapping rows marked `deferred` keep the nested GreenPut workspace working until P7; nothing in this ADR forces that convergence.
- Open items: D1 to D3, Chief's sign-off, and the unconfirmed names T48 must verify (`greenput-admin` is retired; Pages `basenative` and the Cloudflare account's live names are not readable from the repo).

## Verification

Run on the SEM Tower worktree and the Mac mini: `node tools/deploy/layout-check.mjs --map`, `--repo` and `--names` (all ok), `node --test tools/deploy/test/layout-check.test.mjs` and `pnpm nx run deploy-tools:test`. The first draft of the Context, Decision and Consequences prose was written by a local model (gemma4:12b on the Tower) from a fact pack, and every claim was then checked against the repo. Corrections: the fact pack said the `@basenative` packages are published to npm, which the repo does not show (the workspace root is private), so the ADR states only the 45 package.json files; the draft said Pages projects cannot be renamed "without breaking", but they cannot be renamed at all; it had no open decisions, no ADR 0007 amendment, and no reconciliation of ADR 0008's check target with F28's tag lint; and its tool path and billing placement were checked and corrected (tools/scripts/new-app.mjs, the billing:greenput tag).
