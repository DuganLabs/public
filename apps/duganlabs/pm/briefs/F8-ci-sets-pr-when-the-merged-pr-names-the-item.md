# F8 — CI sets pr when the merged PR names the item

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R3
- epic: E5
- cards: T10
- prs: 
- source: SEM request, 2026-12-05

## Problem

A card in Done needs `pr:` (lint in libs/pm/src/model.js). A brief records proof in `prs:`. fsm.js allows role ci to enter done only when pr or prs is set, unless the actor is the owner. Today a person writes those fields after merge. queueItems in libs/pm/src/runner.js tells the worker to set them by hand. No workflow reads a merged pull request and writes the field. .github/workflows/ci.yml has contents: read, so it cannot push the update.

## Users

The SEM and CI, closing work with proof. The owner, reading /pm.

## Outcome

When a pull request merges, CI writes that pull request's URL onto every PM item the pull request names. The item's column stays as it was.

## Scope

In: a workflow that runs on a merge to main, for items named in the pull request body.
Out: moving the item to Done. The SEM or the owner does that, and the FSM still blocks done with no proof unless the actor is the owner. Out: creating items that do not already exist.

## Acceptance criteria

- [ ] A pull request merged to main whose body contains a line `PM: <app>/<id>` (id is a T# card or an F# brief that exists in that app) gets one follow-up commit on main. A card gains `pr: https://github.com/DuganLabs/public/pull/<n>`. A brief gains that URL in `prs:`. The item's status and column do not change.
- [ ] The same commit regenerates that app's pm.generated.js, the root BOARD.md, and the repo index via `node tools/pm/sync.mjs`.
- [ ] A merged pull request whose body has no `PM:` line does not change any file under apps/*/pm.
- [ ] `PM: <app>/<id>` for an id that is not in that app does not create an item and does not edit other items.
- [ ] The follow-up commit's message and diff contain no `PM:` line, so the workflow does not schedule itself again. Its logs do not print secret values.

## Metrics

none

## Links

- .github/workflows/ci.yml
- libs/pm/src/model.js
- libs/pm/src/fsm.js
- libs/pm/src/runner.js
- tools/pm/sync.mjs
- docs/agentic/pm.md
