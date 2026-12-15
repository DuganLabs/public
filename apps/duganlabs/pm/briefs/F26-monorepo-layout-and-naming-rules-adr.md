# F26 — Monorepo layout and naming rules (ADR): one directory per product

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E12
- cards: T39
- priority: P1
- size: S
- source: Chief, 2026-12-05 (the owner's direction: paths mirror URLs, www for the apex, no TLD in folder names)
- prs: 

## Problem

Each product is split across sibling directories under apps/ (greenput + greenput-platform, duganlabs + duganlabs-private, pendingbusiness + pendingbusiness-app, t4bs + t4bs-game, warrendugan + warrendugan-private, and basenative + basenative-framework). basenative-framework is a library that sits under apps/. Folder names do not follow the URL: the apex site is not `www`, and private apps are siblings instead of a `private` subdirectory. Nx project names, directory names and Worker names follow three different patterns: `dl-` (most sites), `gp-` (hipowerinc) and no prefix (t4bs, pending-business, greenput-api, basenative-worker, duganlabs-private).

## Users

Agents and humans finding code; CAO and SEM running builds; new-app.

## Outcome

One written decision record (ADR) that fixes the target layout, the Nx project naming rule, and the Worker/Pages naming convention. Every later card in E12 implements it.

## Scope

In: the target layout `apps/<domain-stem>/<subdomain>`, with no TLD in the folder name, `www` for the apex, `private` for `private.<domain>`, and the per-domain board at `apps/<domain-stem>/pm`. Two framework library roots, matching "Built on GreenPut with BaseNative": `libs/basenative` (UI, design system, runtime; today `apps/basenative-framework`, npm names unchanged) and `libs/greenput` (lead flows, the consent ledger and CMP, email subscribe, billing and hosting IaC, reusable by every app; F30). All other shared library code is BaseNative; GreenPut is the exception. Reusable framework parts of `greenput-platform/workspace` move into `libs/greenput`. GreenPut's deployable apps (API, platform, marketing, tenant sites) live under `apps/greenput/<subdomain>`. The leads Worker (no public route) becomes `services/leads`. The Nx rule is `<domain-stem>-<subdomain>` (e.g. `greenput-www`, `greenput-private`). The Worker/Pages rule stays `<product>-<part>` with `-staging` for staging and no `dl-`/`gp-` prefixes (billing placement lives in deploy.json, not the name). Exceptions list (`pending-business` stays, under the existing ADR exception per Chief's Dec 5 Plaid decision).

Current to target (path only in F27):

| Today | Target |
|---|---|
| `apps/greenput` | `apps/greenput/www` |
| reusable framework code in `apps/greenput-platform/workspace` (lead flows, consent, email, billing and hosting IaC) | `libs/greenput` (F30) |
| GreenPut deployable apps in that workspace (API, platform, marketing, tenant sites, brand) | `apps/greenput/<subdomain>` (e.g. `api`, `platform`, `marketing`, `tenant`, `brand` as the ADR maps each hostname) |
| `apps/duganlabs` | `apps/duganlabs/www` |
| `apps/duganlabs-private` | `apps/duganlabs/private` |
| `apps/pendingbusiness` | `apps/pendingbusiness/www` |
| `apps/pendingbusiness-app` | `apps/pendingbusiness/private` |
| `apps/t4bs` | `apps/t4bs/www` |
| `apps/t4bs-game` | `apps/t4bs/private` |
| `apps/warrendugan` | `apps/warrendugan/www` |
| `apps/warrendugan-private` | `apps/warrendugan/private` |
| `apps/basenative`, `boxsized`, `hipowerinc`, `theduganhouse`, `visitnorthwood`, `warrenmd` | `apps/<stem>/www` |
| each domain's `pm/` | `apps/<stem>/pm` |
| `apps/basenative-framework` | `libs/basenative` |
| `apps/leads` | `services/leads` |

### Library roots: coming-soon and pm

- `libs/coming-soon` is not kept as a third long-term root. It is today's assembler of landing chrome plus lead intake. After E11 those concerns split along the two frameworks: chrome, tokens and components fold into `libs/basenative`; the lead form, subscribe flow and consent wiring fold into `libs/greenput`. During the move window it may stay as a thin importer of both, then be retired once the coming-soon rollout (E11 F24) no longer needs it. A third framework root would recreate the split this epic removes.
- `libs/pm` stays as it is. It is the monorepo's TPM/SEM board and brief kit (model, FSM, /pm page), not a product framework and not GreenPut or BaseNative UI. Folding it into either root would mix org tooling with a shipping product library.
- `libs/greenput` builds on `libs/basenative` wherever it can (UI components, theme, forms, runtime, auth helpers). Dependencies run one way only, greenput → basenative, never the reverse, enforced by an Nx module-boundary lint with tags `scope:basenative` and `scope:greenput` (F30). GreenPut reimplements no UI primitive that BaseNative already has; any gap becomes a BaseNative card first.

Out: doing any move or rename (F27, F29, F30).

Facts on main (2026-12-14) the ADR must start from:

- #141 (E12 slice 1) already moved apps/leads to services/leads, apps/duganlabs to apps/duganlabs/www and apps/duganlabs-private to apps/duganlabs/private, with `tools/deploy/app-dir.mjs` resolving app name to directory.
- `libs/basenative` already exists and is `@duganlabs/basenative` (UI and runtime, ADR 0008 P1). The table above sends `apps/basenative-framework` (45 `@basenative/*` packages) to the same path, so the ADR must pick a different target or merge plan. Until it does, T40's basenative-framework half stays in Backlog.
- `libs/greenput` exists with createTenant, signup, DOI, mailer and the dogfood gate. `apps/greenput-platform` convergence is ADR 0008 P7 (its own ADR), so F30 must not move its code before that ADR.
- Existing ADR 0008 states the Nx boundary check (a `check` target on libs/basenative) rather than an Nx tag lint; the ADR must reconcile this with the tag-lint wording in F28 and F30.

## Acceptance criteria

- [ ] The ADR is in `docs/adr/` and lists every current directory, Nx project, Worker and Pages project, mapped to its target name.
- [ ] The ADR states that folder names contain no TLD, that paths mirror the URL with `www` for the apex, that new-app scaffolds `apps/<domain-stem>/www` plus `apps/<domain-stem>/pm`, that library code has two framework roots (`libs/basenative` and `libs/greenput`) with the coming-soon and pm decisions above, and that greenput depends on basenative one way only (F30).
- [ ] The ADR resolves the libs/basenative name collision and says which rows are already done by #141 and ADR 0008 (P1 to P6).
- [ ] Every mapping is tagged either `path-only` or `live`. Live means it changes a Worker name, route, service or D1 binding, Doppler config, secrets-push target or deploy.json target.
- [ ] The Nx naming rule is checkable by a script (used in F28's CI check).
- [ ] Exceptions are listed with a reason, and Chief signs off on the ADR before F27 starts.

## Metrics

Directories, projects and Workers that match the rule (target: 100% of path-only items after F27, and live items as F29 cards land).

## Links

- Epic: pm/EPICS.md
- Depends on: repo-index/INDEX.md, AGENTS.md map, each app's project.json, wrangler.toml and deploy.json.
