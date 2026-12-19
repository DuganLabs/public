# ADR 0009 — Monorepo layout and naming rules

- Status: **accepted** (Chief sign-off, 2026-12-14, with decisions D1 to D3 recorded below)
- Date: 2026-12-15
- Owner: SEM (brief F26, epic E12; card duganlabs/T39)
- Related: ADR 0007 (public monorepo control plane), ADR 0008 (BaseNative / GreenPut boundary), duganlabs briefs F26 (this ADR), F27 (path moves), F28 (tooling and CI check), F29 (Worker renames), F30 (libs/greenput)
- Amends: ADR 0007 decision 1 ("every domain lives as `apps/<domain>`") now that this ADR is accepted. ADR 0007 and ADR 0008 carry a pointer to this ADR.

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
7. **Worker and Pages names equal the Nx project name** (staging adds `-staging`). No `dl-` or `gp-` prefix. By D2 this applies to new Workers; existing Workers keep their names (see Decisions). Billing is a `billing:greenput` tag in the project's `project.json`, not a name prefix. F26 said billing sits in `deploy.json`; it does not, the tag is in `apps/hipowerinc/project.json`.
8. **Every mapping is tagged.** `path-only` changes a directory or an Nx name and nothing else. `live` changes a Worker name, route, service or D1 binding, Doppler config, secrets-push target or `deploy.json` target, or creates a Pages project. The tag is derived by the checker (`validateMap`): every Worker and Pages row is `live`, every directory and Nx row is `path-only`.
9. **Ordering rule for GreenPut.** Today `apps/greenput/brand/` is the site's generated brand-asset folder (10 files, written by `pnpm brand:build`). When `apps/greenput` moves to `apps/greenput/www` (T41) it moves to `apps/greenput/www/brand`. Only then can `apps/greenput/brand` exist as the deployable that serves `brand.greenput.com` (P7). The same holds for the other four deployables.

## Decisions

Chief signed off on this ADR on 2026-12-14 and decided D1 to D3.

### D1. The `libs/basenative` name collision: option A

`apps/basenative-framework` moves to `libs/basenative-framework`. It is a path-only move, parked there until P7 decides what is merged into `libs/basenative` (card T40, which stays in Backlog until P7). `libs/basenative` already holds `@duganlabs/basenative` (ADR 0008 P1), so it is not the target.

### D2. Worker prefix: no live renames

No live Worker renames. Warren deferred live Worker renames (T48 to T53), and the `dl-*` to `gp-*` renames stay deferred under ADR 0008. Renaming live Workers is risk with no visitor value before there are customers. New Workers follow the no-prefix convention in decision 7. Each existing Worker keeps its name, and each is covered by a post-customers card (T48 to T53, grouped by rename stage). In the map these Workers are exception E6.

### D3. The leads Worker: documented exception

`dl-leads` stays as a documented exception with no rename (exception E7). It is revisited alongside the D2 cards (card T605044). The D1 databases `dl-leads` and `dl-leads-staging` are never renamed.

### Sign-off

- Chief's sign-off on this ADR (AC6 of F26): **recorded**, 2026-12-14, with D1 to D3 as above. F27 path-only moves may start.

## Mapping tables

Generated from `docs/adr/0009-layout-map.json` by `node tools/deploy/layout-check.mjs --markdown` and compared with it by a unit test. Each row is tagged `path-only` or `live`. Status values: `done` (already on main), `pending` (a follow-up card does it), `deferred` (waits for the P7 ADR), `retire` (deleted), `decision` (was used while D1 or D3 was open; none remain), `exception` (listed below).

<!-- layout-map:begin -->
#### Directories

| From | To | Tag | Status | Card | Note |
|---|---|---|---|---|---|
| `apps/basenative` | `apps/basenative/www` | path-only | done | T46 | Moved by T46 (F27). |
| `apps/boxsized` | `apps/boxsized/www` | path-only | done | T46 | Moved by T46 (F27). |
| `apps/greenput` | `apps/greenput/www` | path-only | pending | T41 |  |
| `apps/hipowerinc` | `apps/hipowerinc/www` | path-only | done | T46 | Moved by T46 (F27). |
| `apps/pendingbusiness` | `apps/pendingbusiness/www` | path-only | done | T43 | Moved by T43 (F27). |
| `apps/t4bs` | `apps/t4bs/www` | path-only | done | T44 | Moved by T44 (F27). |
| `apps/theduganhouse` | `apps/theduganhouse/www` | path-only | done | T46 | Moved by T46 (F27). |
| `apps/visitnorthwood` | `apps/visitnorthwood/www` | path-only | done | T46 | Moved by T46 (F27). |
| `apps/warrendugan` | `apps/warrendugan/www` | path-only | done | T45 | Moved by T45 (F27). |
| `apps/warrenmd` | `apps/warrenmd/www` | path-only | done | T46 | Moved by T46 (F27). |
| `apps/duganlabs/www` | same | path-only | done | T42 | Moved by #141 (T42). |
| `apps/duganlabs/private` | same | path-only | done | T42 | Moved by #141 (T42). Holds worker/, pages/ and tests/. |
| `apps/pendingbusiness-app` | `apps/pendingbusiness/private` | path-only | done | T43 | Nested workspace (site, core, worker) moves as one unit. Moved by T43 (F27). |
| `apps/t4bs-game` | `apps/t4bs/private` | path-only | done | T44 | Keeps its own npm lockfile (pnpm-workspace.yaml excludes it). Moved by T44 (F27). |
| `apps/warrendugan-private` | `apps/warrendugan/private` | path-only | done | T45 | Moved by T45 (F27). |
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
| `apps/basenative-framework` | `libs/basenative-framework` | path-only | deferred | T40 | ADR 0009 D1 (decided): apps/basenative-framework moves to libs/basenative-framework, a path-only move, parked there until P7 decides what is merged into libs/basenative. 45 @basenative/* npm packages; npm names unchanged. |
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
| `basenative-framework` | same | path-only | deferred | T40 | Unchanged under D1; its inner projects keep their names (nested workspace, E5). Parked until P7. |
| `audit` | same | path-only | exception |  | Exception E2: tools/* projects are exempt from the Nx rule. |
| `deploy-tools` | same | path-only | exception |  | Exception E2: tools/* projects are exempt from the Nx rule. |

#### Workers

| From | To | Tag | Status | Card | Note |
|---|---|---|---|---|---|
| `dl-basenative` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to basenative-www (and its -staging Worker) is deferred post-customers. |
| `dl-boxsized` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to boxsized-www (and its -staging Worker) is deferred post-customers. |
| `dl-greenput` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to greenput-www (and its -staging Worker) is deferred post-customers. |
| `gp-hipowerinc` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to hipowerinc-www (and its -staging Worker) is deferred post-customers. Billing is the project.json tag billing:greenput, not the Worker name. |
| `dl-pendingbusiness` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to pendingbusiness-www (and its -staging Worker) is deferred post-customers. |
| `dl-t4bs` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to t4bs-www (and its -staging Worker) is deferred post-customers. |
| `dl-theduganhouse` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to theduganhouse-www (and its -staging Worker) is deferred post-customers. |
| `dl-visitnorthwood` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to visitnorthwood-www (and its -staging Worker) is deferred post-customers. |
| `dl-warrendugan` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to warrendugan-www (and its -staging Worker) is deferred post-customers. |
| `dl-warrenmd` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to warrenmd-www (and its -staging Worker) is deferred post-customers. |
| `dl-duganlabs` | same | live | exception | T50 | Exception E6 (ADR 0009 D2): existing Worker keeps its name; the live rename to duganlabs-www (and its -staging Worker) is deferred post-customers. |
| `duganlabs-private` | same | live | done |  | Already matches. |
| `pending-business` | same | live | exception |  | Exception E1: Plaid key material is bound to this Worker name and the unsynced Doppler config prd_pending_business. |
| `warrendugan-private` | same | live | done |  | Already matches. |
| `greenput-api` | same | live | done |  | Already matches. |
| `greenput-brand` | same | live | done |  | Already matches. |
| `greenput-marketing` | same | live | done |  | Already matches. |
| `greenput-tenant` | same | live | done |  | Already matches. |
| `dl-leads` | same | live | exception | T605044 | Exception E7 (ADR 0009 D3): dl-leads stays as a documented exception and keeps its name, revisited alongside the D2 cards T48-T53. Staging dl-leads-staging also keeps its name. D1 databases dl-leads and dl-leads-staging are never renamed. |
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
| E1 | Worker pending-business, Doppler config prd_pending_business | Plaid key material (PLAID_CREDENTIALS_KEKS) is set only on this Worker and lives in an unsynced Doppler config (ADR 0007, standards/secrets-doppler.md, docs/org/DOPPLER.md). Chief's 2026-12-05 Plaid decision, recorded in brief F26. The directory and Nx project still follow the rule. |
| E2 | tools/* projects (audit, deploy-tools) | Internal tooling, not products; they have no domain stem. |
| E3 | Worker basenative-worker (example config) | An example wrangler.toml shipped inside the BaseNative framework workspace; no workflow deploys it, so there is nothing live to rename. |
| E4 | Nx projects basenative-kit and greenput-kit | The -kit suffix avoids a clash with the site projects basenative and greenput. Each library takes its directory name (basenative, greenput) when its site project is renamed to <stem>-www. |
| E5 | Projects inside nested workspaces (basenative-framework, greenput-platform, pendingbusiness-app) | Each nested workspace has its own Nx root and its own names; the rule applies to the root graph. Nested apps that leave a workspace (greenput api, app, brand, marketing, tenant) follow the rule when they join the root graph. |
| E6 | Existing Workers whose names differ from the naming rule (dl-* site Workers, gp-hipowerinc) | ADR 0009 D2 (Chief sign-off, 2026-12-14): no live Worker renames. Each existing Worker keeps its name, and the T48-T53 renames, including dl-* to gp-* under ADR 0008, stay deferred as post-customers cards. New Workers use the no-prefix convention. |
| E7 | Worker dl-leads | ADR 0009 D3 (Chief sign-off, 2026-12-14): dl-leads, the one Worker every site binds to through LEADS, stays as a documented exception with no rename, revisited alongside the D2 cards (T605044). |

## Consequences

- One rule gives path, Nx name, Worker name and hostname from the domain and subdomain. A script checks the Nx and path part; the Worker part applies to new Workers (D2), and existing Workers keep their names until the post-customers cards.
- Path-only rows are reversible with a git revert. Live rows are not: each needs blue/green, a rollback plan and the owner's yes before the old Worker is deleted (T48 inventories live names first).
- ADR 0008's one-way boundary stays enforced throughout; the tag lint replaces the check target only after it passes the same fixtures.
- Mapping rows marked `deferred` keep the nested GreenPut workspace working until P7; nothing in this ADR forces that convergence.
- D1 to D3 and Chief's sign-off are recorded above. Still open: the unconfirmed names T48 must verify (`greenput-admin` is retired; Pages `basenative` and the Cloudflare account's live names are not readable from the repo).

## Verification

Run on the SEM Tower worktree and the Mac mini: `node tools/deploy/layout-check.mjs --map`, `--repo` and `--names` (all ok), `node --test tools/deploy/test/layout-check.test.mjs` and `pnpm nx run deploy-tools:test`. The first draft of the Context, Decision and Consequences prose was written by a local model (gemma4:12b on the Tower) from a fact pack, and every claim was then checked against the repo. Corrections: the fact pack said the `@basenative` packages are published to npm, which the repo does not show (the workspace root is private), so the ADR states only the 45 package.json files; the draft said Pages projects cannot be renamed "without breaking", but they cannot be renamed at all; it had no open decisions, no ADR 0007 amendment, and no reconciliation of ADR 0008's check target with F28's tag lint; and its tool path and billing placement were checked and corrected (tools/scripts/new-app.mjs, the billing:greenput tag).
