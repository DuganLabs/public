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
- source: Chief, 2026-12-05 (the owner's direction: one directory per product)
- prs: 

## Problem

Each product is split across sibling directories under apps/ (greenput + greenput-platform, duganlabs + duganlabs-private, pendingbusiness + pendingbusiness-app, t4bs + t4bs-game, warrendugan + warrendugan-private, and basenative + basenative-framework). basenative-framework is a library that sits under apps/. Nx project names, directory names and Worker names follow three different patterns: `dl-` (most sites), `gp-` (hipowerinc) and no prefix (t4bs, pending-business, greenput-api, basenative-worker, duganlabs-private).

## Users

Agents and humans finding code; CAO and SEM running builds; new-app.

## Outcome

One written decision record (ADR) that fixes the target layout, the Nx project naming rule, and the Worker/Pages naming convention. Every later card in E12 implements it.

## Scope

In: target layout `apps/<product>/{site, private | app | platform, pm}`; libraries under `libs/` (basenative-framework becomes `libs/basenative`, its npm names unchanged); a decision on where the dl-leads service lives (proposed: `apps/greenput/leads`, since GreenPut owns lead intake in E11); the Nx rule `<product>-<part>` (e.g. `greenput-site`, `greenput-platform`, `pendingbusiness-app`); the Worker/Pages rule `<product>-<part>` with `-staging` for staging and no `dl-`/`gp-` prefixes (billing placement lives in deploy.json, not the name); and an exceptions list (`pending-business` stays, under the existing ADR exception per Chief's Dec 5 Plaid decision).
Out: doing any move or rename (F27, F29).

## Acceptance criteria

- [ ] The ADR is in `docs/adr/` and lists every current directory, Nx project, Worker and Pages project, mapped to its target name.
- [ ] Every mapping is tagged either `path-only` or `live`. Live means it changes a Worker name, route, service or D1 binding, Doppler config, secrets-push target or deploy.json target.
- [ ] The Nx naming rule is checkable by a script (used in F28's CI check).
- [ ] Exceptions are listed with a reason, and Chief signs off on the ADR before F27 starts.

## Metrics

Directories, projects and Workers that match the rule (target: 100% of path-only items after F27, and live items as F29 cards land).

## Links

- Epic: pm/EPICS.md
- Depends on: repo-index/INDEX.md, AGENTS.md map, each app's project.json, wrangler.toml and deploy.json.
