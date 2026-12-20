# F42 — Align architecture docs, GreenPut onboarding, and CI standards with E18/E19 and Nx MCP

- status: accepted
- owner: tpm
- epic: E20
- cards: T930103
- priority: P0
- size: M
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren mandate, 2026-12-19

## Problem

Recent E18/E19/Nx merges shipped `libs/basenative/src/components.js`, the iOS-foundation visual layer, `data-theme` brand CSS toggling, `services/tenant-site/`, `tools/greenput/seed-all-domains.mjs`, and Nx MCP configuration — several docs, runbooks, and CI standards still describe the older pre-E18/E19 flow.

## Users

Owners, contributors, and AI agents reading `docs/architecture/`, `docs/greenput/`, and `standards/ci.md`.

## Outcome

All architecture docs, onboarding runbooks, and CI standards accurately reflect the shipped E18/E19 runtime and Wave 1/2 cutover procedure.

## Scope

In:
- Update `docs/architecture/`, `docs/greenput/`, `standards/ci.md`, and `services/tenant-site/README.md` to reflect `components.js`, `data-theme` toggling, `services/tenant-site/`, `seed-all-domains.mjs`, and Nx MCP setup.
- Verify all markdown links remain valid.

Out:
- Modifying runtime code or live infrastructure.

## Acceptance criteria

- [ ] Architecture, onboarding, and CI docs match `main` after E18/E19 foundation merges.
- [ ] `pnpm repo-index --check` and `tools/ci/guard.sh` pass cleanly.

## Metrics

Zero stale pre-E18/E19 architecture instructions in `docs/` and `standards/`.

## Links

- CI standards: `standards/ci.md`
- Tenant worker README: `services/tenant-site/README.md`
- Epics: `pm/EPICS.md`
