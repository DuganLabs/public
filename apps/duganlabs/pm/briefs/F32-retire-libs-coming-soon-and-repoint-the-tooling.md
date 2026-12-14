# F32 — Retire libs/coming-soon and repoint the tooling (ADR 0008 P6)

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- cards: T57
- prs: 
- epic: E14
- priority: P1
- size: M
- after: F31
- source: Chief, 2026-12-14 (Warren: GreenPut foundation first; ADR 0008)

## Problem

libs/coming-soon is a compatibility shim after P2 to P5. Until it is retired, the Nx site plugin, new-app.mjs, libs/pm, tools/synthetic and the repo index still point at it, and new sites can be scaffolded on the old kit.

## Users

CAO and SEM, and every future micro-site.

## Outcome

Nothing imports libs/coming-soon, and the tooling reads libs/greenput and libs/basenative.

## Scope

In: delete libs/coming-soon after F31, repoint tools/nx/coming-soon-site.js, tools/scripts/new-app.mjs, libs/pm, tools/synthetic and the repo index, and update docs. Out: the live Worker renames (F29), the P7 convergence.

## Acceptance criteria

- [ ] grep finds no import of libs/coming-soon or @duganlabs/coming-soon outside git history.
- [ ] The Nx build, tests, synthetic and `node tools/pm/sync.mjs --check` pass in CI.
- [ ] Every site still builds to byte-identical output apart from F31 changes.
- [ ] If .github/workflows changes, the PR lists it as a protected path.

## Metrics

Imports of libs/coming-soon: from the current count to 0.

## Links

- docs/adr/0008-basenative-greenput-boundary.md
