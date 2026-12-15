# F32 — Retire or repoint the archived greenput-platform verify-t7 and verify-t8 scripts

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +0
- epic: E12
- cards: T698931
- priority: P3
- size: XS
- lane: cao
- design_ac: N/A, no UI
- source: TPM groom-11, 2026-12-14
- prs: 

## Problem

In the archived apps/greenput-platform/workspace, apps/site/verification/verify-t7-tokens.mjs and verify-t8-components.mjs still point at libs/coming-soon paths. T62 deletes libs/coming-soon, and the scripts now only print INFO, so they can never fail.

## Users

CAO and agents checking BaseNative token and component use.

## Outcome

No archived verification script reads a libs/coming-soon path. Each is either retired or repointed at libs/basenative.

## Scope

In: the two archived scripts only. Non-blocking. CAO lane.
Out: tools/pm/verify-t7-tokens.mjs and verify-t8-components.mjs, which duganlabs T62 already owns.

## Acceptance criteria

- [ ] Neither archived script references libs/coming-soon: each is deleted, or reads libs/basenative and fails when its check fails.
- [ ] CI stays green, and no live deploy changes.

## Metrics

Archived verify scripts that read libs/coming-soon (target 0).

## Links

- Epic: pm/EPICS.md
- Archived scripts: apps/greenput-platform/workspace/apps/site/verification/
- Related: duganlabs T62 (deletes libs/coming-soon)
