# F28 — Tooling follows the new layout: new-app, repo-index, PM sync, CI and AGENTS.md

- status: dropped
- dropped: superseded by ADR 0012 / E17 / E19 (new-app scaffold for apps/<stem>/www is frozen and banned by tools/ci/no-new-business-apps.mjs; PR #546)
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E12
- cards: T47
- priority: P1
- size: M
- after: F26
- source: Chief, 2026-12-05 (the owner's direction: paths mirror URLs, www for the apex, no TLD in folder names)
- prs: 

## Problem

Repo tools assume `apps/<domain>/` is both the site and the PM home. That includes `tools/scripts/new-app.mjs`, `tools/nx/coming-soon-site.js`, `tools/repo-index/build.mjs`, `tools/pm` (sync, seed, agent), `tools/deploy/*`, `tools/secrets/drift.mjs`, CI workflow path filters, AGENTS.md and CLAUDE.md. Moving directories without updating them breaks CI and the /pm boards.

Status 2026-12-14: `tools/deploy/app-dir.mjs` already resolves app name to directory for deploy, build and brand tools (#141). The shared helper in this brief should extend it rather than add a second one. #182 already scaffolds tenant sites; the layout change (apps/<stem>/www) waits on T39.

## Users

CAO and SEM; every agent that reads AGENTS.md or repo-index first.

## Outcome

Every tool works with both the old and the new layout during the move window, and switches to the new layout only once F27 completes. New apps are scaffolded as `apps/<domain-stem>/www` with the board at `apps/<domain-stem>/pm`.

## Scope

In: path resolution in each tool through one helper (domain-stem, subdomain, path), new-app scaffolding `apps/<domain-stem>/www` + `apps/<domain-stem>/pm` (no TLD in the folder; `example.com` becomes `apps/example/www`), repo-index grouping parts under their domain stem, PM sync reading `apps/<domain-stem>/pm`, workflow path filters, an Nx naming check (`<domain-stem>-<subdomain>`), an Nx module-boundary lint with tags `scope:basenative` and `scope:greenput` that allows only greenput → basenative (F30), and updates to AGENTS.md, CLAUDE.md and docs/agentic/pm.md.
Out: live renames.

## Acceptance criteria

- [ ] One shared path helper is used by new-app, repo-index, tools/pm and tools/deploy, with unit tests for the old and new layouts.
- [ ] `new-app.mjs example.com` creates `apps/example/www` and `apps/example/pm` (not `apps/example.com/…` and not `apps/example/site`), and the generated project passes CI.
- [ ] repo-index lists one row per domain stem with its subdomains, and INDEX.md points to the ADR.
- [ ] PM sync and the libs/pm test find every board at `apps/<domain-stem>/pm` after the moves (the test's app count stays at 11 or more).
- [ ] A CI check enforces the Nx naming rule from F26 (`<domain-stem>-<subdomain>`, e.g. `greenput-www`).
- [ ] An Nx module-boundary lint with tags `scope:basenative` and `scope:greenput` allows only greenput → basenative, never the reverse (F30). CI fails a reverse import.
- [ ] The AGENTS.md map and CLAUDE.md describe the new layout in the same PR as the last move.

## Metrics

CI green through every move PR.

## Links

- Epic: pm/EPICS.md
- Depends on: F26, F30; tools/scripts/new-app.mjs, tools/nx/coming-soon-site.js, tools/repo-index/build.mjs, tools/pm/*.mjs, tools/deploy/*, tools/secrets/drift.mjs, .github/workflows/*.yml, AGENTS.md.
