# F26 — Monorepo layout and naming rules (ADR): one directory per product

- status: proposed
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E12
- cards: T39
- priority: P1
- size: S
- after: Dec 9 usage reset
- source: Chief, 2026-12-05 (the owner's direction: paths mirror URLs, www for the apex, no TLD in folder names)
- prs: 

## Problem

Each product is split across sibling directories under apps/ (greenput + greenput-platform, duganlabs + duganlabs-private, pendingbusiness + pendingbusiness-app, t4bs + t4bs-game, warrendugan + warrendugan-private, and basenative + basenative-framework). basenative-framework is a library that sits under apps/. Folder names do not follow the URL: the apex site is not `www`, and private apps are siblings instead of a `private` subdirectory. Nx project names, directory names and Worker names follow three different patterns: `dl-` (most sites), `gp-` (hipowerinc) and no prefix (t4bs, pending-business, greenput-api, basenative-worker, duganlabs-private).

## Users

Agents and humans finding code; CAO and SEM running builds; new-app.

## Outcome

One written decision record (ADR) that fixes the target layout, the Nx project naming rule, and the Worker/Pages naming convention. Every later card in E12 implements it.

## Scope

In: the target layout `apps/<domain-stem>/<subdomain>`, with no TLD in the folder name, `www` for the apex, `private` for `private.<domain>`, and the per-domain board at `apps/<domain-stem>/pm`. Non-site code leaves apps/: `basenative-framework` becomes `libs/basenative` (npm names unchanged; `libs/` already holds coming-soon and pm), and the leads Worker (no public route) becomes `services/leads`. The Nx rule is `<domain-stem>-<subdomain>` (e.g. `greenput-www`, `greenput-private`). The Worker/Pages rule stays `<product>-<part>` with `-staging` for staging and no `dl-`/`gp-` prefixes (billing placement lives in deploy.json, not the name). Exceptions list (`pending-business` stays, under the existing ADR exception per Chief's Dec 5 Plaid decision).

Current to target (path only in F27):

| Today | Target |
|---|---|
| `apps/greenput` | `apps/greenput/www` |
| `apps/greenput-platform` | `apps/greenput/platform` (the ADR may later use a real subdomain folder such as `api` or `brand` if a part maps to one hostname) |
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

Out: doing any move or rename (F27, F29).

## Acceptance criteria

- [ ] The ADR is in `docs/adr/` and lists every current directory, Nx project, Worker and Pages project, mapped to its target name.
- [ ] The ADR states that folder names contain no TLD, that paths mirror the URL with `www` for the apex, and that new-app scaffolds `apps/<domain-stem>/www` plus `apps/<domain-stem>/pm`.
- [ ] Every mapping is tagged either `path-only` or `live`. Live means it changes a Worker name, route, service or D1 binding, Doppler config, secrets-push target or deploy.json target.
- [ ] The Nx naming rule is checkable by a script (used in F28's CI check).
- [ ] Exceptions are listed with a reason, and Chief signs off on the ADR before F27 starts.

## Metrics

Directories, projects and Workers that match the rule (target: 100% of path-only items after F27, and live items as F29 cards land).

## Links

- Epic: pm/EPICS.md
- Depends on: repo-index/INDEX.md, AGENTS.md map, each app's project.json, wrangler.toml and deploy.json.
