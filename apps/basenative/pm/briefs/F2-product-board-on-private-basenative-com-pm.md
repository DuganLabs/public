# F2 — Product board on private.basenative.com/pm

- status: in_progress
- owner: product-manager
- roadmap: R3
- epic: E1
- cards: T2, T3
- prs: https://github.com/DuganLabs/public/pull/91

## Problem

Product and project state for BaseNative lived in chat and in heads, so agents could not pick it up and the owner could not see it in one place.

## Users

The owner, deciding what is next; the product-manager and project-manager agents, working through PRs.

## Outcome

private.basenative.com/pm shows the kanban, the feature briefs, roadmap, personas and metrics straight from the repo files, behind the passkey login.

## Scope

In: libs/pm model, FSM and lint; /pm, /pm/briefs/<F#> and /pm.json; seeded boards and briefs.
Out: editing from the page (phase 2: owner actions open a PR), D1 mirror.

## Acceptance criteria

- [x] Without an owner session, /pm and /pm.json redirect to /login (tested in libs/pm/test/handler.test.mjs)
- [x] The apex never serves /pm
- [ ] /pm renders the five-column kanban and the brief list from apps/basenative/pm/
- [ ] /pm/briefs/F2 renders this brief
- [ ] The owner has opened /pm on production after the deploy

## Metrics

none yet

## Links

- `libs/pm/`
- `docs/agentic/pm.md`
- https://github.com/DuganLabs/public/pull/91
