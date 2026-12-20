# F18 — Wire real SVG brand marks into BaseNative builder and reconcile design-system control docs

- status: accepted
- owner: tpm
- epic: E20
- cards: T930101
- priority: P0
- size: S
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren mandate, 2026-12-19

## Problem

`libs/basenative/src/builder.js` currently renders a letter avatar fallback instead of each domain's registered SVG mark from `libs/basenative/src/marks/index.js`. Meanwhile, `docs/design-system/components-and-behaviors.md` documents 12 iOS controls that are not yet shipped in `@basenative/components`, creating doc-vs-code drift.

## Users

All visitors across all 11 DuganLabs domains and developers/agents consulting `docs/design-system/`.

## Outcome

Builder-generated sites render real SVG brand marks for all 11 registered domains (falling back to the monogram only for unknown tenants), and `docs/design-system/components-and-behaviors.md` explicitly marks the 12 unshipped controls as planned.

## Scope

In:
- Wire `marks` from `./marks/index.js` into `libs/basenative/src/builder.js` with safe fallback to the monogram for unknown tenants.
- Add unit tests in `libs/basenative/test/builder.test.mjs` verifying real SVG mark rendering and unknown-tenant fallback.
- Mark the 12 unshipped iOS controls in `docs/design-system/components-and-behaviors.md` as `status: planned`.

Out:
- Implementing the 12 new controls in `@basenative/components` (separate follow-up).

## Acceptance criteria

- [ ] `renderSitePage` renders real `<svg>` brand marks for registered domains (`hipowerinc`, `basenative`, `duganlabs`, etc.).
- [ ] Unknown custom tenants safely fall back to the single-letter monogram.
- [ ] Unshipped iOS controls in `docs/design-system/components-and-behaviors.md` are explicitly marked planned.
- [ ] Builder, component, and `services/tenant-site` tests pass.

## Metrics

11/11 registered domains render real SVG marks in the builder; 0 undocumented control-status gaps in `components-and-behaviors.md`.

## Links

- Builder: `libs/basenative/src/builder.js`
- Marks: `libs/basenative/src/marks/index.js`
- Design system: `docs/design-system/components-and-behaviors.md`
- Epics: `pm/EPICS.md`
