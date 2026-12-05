# F28 — Tooling follows the new layout: new-app, repo-index, PM sync, CI and AGENTS.md

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E12
- cards: T47
- priority: P1
- size: M
- after: F26
- source: Chief, 2026-12-05 (the owner's direction: one directory per product)
- prs: 

## Problem

Repo tools assume `apps/<domain>/` is both the site and the PM home. That includes `tools/scripts/new-app.mjs`, `tools/nx/coming-soon-site.js`, `tools/repo-index/build.mjs`, `tools/pm` (sync, seed, agent), `tools/deploy/*`, `tools/secrets/drift.mjs`, CI workflow path filters, AGENTS.md and CLAUDE.md. Moving directories without updating them breaks CI and the /pm boards.

## Users

CAO and SEM; every agent that reads AGENTS.md or repo-index first.

## Outcome

Every tool works with both the old and the new layout during the move window, and switches to the new layout only once F27 completes.

## Scope

In: path resolution in each tool through one helper (product, part, path), new-app scaffolding `apps/<product>/site` + `pm`, repo-index grouping parts under their product, PM sync reading `apps/<product>/pm`, workflow path filters, an Nx naming check, and updates to AGENTS.md, CLAUDE.md and docs/agentic/pm.md.
Out: live renames.

## Acceptance criteria

- [ ] One shared path helper is used by new-app, repo-index, tools/pm and tools/deploy, with unit tests for the old and new layouts.
- [ ] `new-app.mjs example.com` creates `apps/example/site` and `apps/example/pm`, and the generated project passes CI.
- [ ] repo-index lists one row per product with its parts, and INDEX.md points to the ADR.
- [ ] PM sync and the libs/pm test find every board after the moves (the test's app count stays at 11 or more).
- [ ] A CI check enforces the Nx naming rule from F26.
- [ ] The AGENTS.md map and CLAUDE.md describe the new layout in the same PR as the last move.

## Metrics

CI green through every move PR.

## Links

- Epic: pm/EPICS.md
- Depends on: F26; tools/scripts/new-app.mjs, tools/nx/coming-soon-site.js, tools/repo-index/build.mjs, tools/pm/*.mjs, tools/deploy/*, tools/secrets/drift.mjs, .github/workflows/*.yml, AGENTS.md.
