# F4 — Design ACs in the brief template

- status: review
- owner: tpm
- epic: E6
- cards: T6
- prs: https://github.com/DuganLabs/public/pull/120
- priority: P0
- size: S
- lane: tpm + cdo
- source: CDO design audit, 2026-12-05

## Problem

Briefs carry free-form acceptance criteria, so brand, favicon, contrast, responsive, and screenshot checks get skipped. The Dec 5 audit says the mono-favicon fix (PR #98) shipped after a first favicon pass because no standard checklist existed.

## Users

Owner. Developer. The TPM, writing the next brief.

## Outcome

Every UI brief starts from the same ten design checks, and `docs/agentic/pm.md` points at that checklist.

## Scope

In: `libs/pm/templates/brief.md` and the pointer in `docs/agentic/pm.md`.
Out: a failing lint. A warning when a UI brief omits the checklist is still open. App code and `content.json` stay as they are.

## Acceptance criteria

- [x] `libs/pm/templates/brief.md` has a "Design ACs (UI briefs)" checklist with the ten standard criteria from the Dec 5 audit (brand block, favicon light and dark, meta and OG, WCAG 2.2 AA, contrast, 375/768/1280, light and dark screenshot QA, BaseNative first, owner-surface parity, no secrets or personal data).
- [ ] `nx run pm:test` still passes, and the pm linter warns (does not fail) when a brief that touches `apps/*/src`, `libs/coming-soon`, or `brand/` omits the checklist.
- [x] `docs/agentic/pm.md` points at the checklist.
- [ ] The CDO reviews UI PRs against the checklist.

#120 added the "Design ACs (UI briefs)" section to `libs/pm/templates/brief.md` and the pointer in `docs/agentic/pm.md`. Those two criteria were already checked. Left unchecked: `libs/pm/src/model.js` does not warn when a UI brief omits the checklist (this brief's scope still calls that warning open), and #120 does not show the CDO reviewing UI PRs against the list. Status stays `review`, not `done`, until both are checked. A done brief needs every criterion checked.

## Metrics

none

## Links

- `libs/pm/templates/brief.md`
- `docs/agentic/pm.md`
- https://github.com/DuganLabs/public/pull/98
- https://github.com/DuganLabs/public/pull/120
