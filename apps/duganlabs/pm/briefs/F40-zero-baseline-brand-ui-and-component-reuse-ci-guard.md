# F40 — Zero baseline brand-UI and component-reuse CI guard

- status: accepted
- owner: tpm
- epic: E18
- cards: T910103
- priority: P0
- size: M
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren mandate, 2026-12-19

## Problem

`tools/ci/brand-ui-baseline.json` still grandfathers 177 raw hex occurrences and multiple inline-style attributes across 34 files outside BaseNative, allowing non-component UI code to linger indefinitely.

## Users

All DuganLabs developers and AI agents working in `DuganLabs/public`.

## Outcome

`tools/ci/brand-ui-baseline.json` is burned down toward/to `0` across all non-BaseNative app UI code, and `tools/ci/brand-ui-guard.mjs` blocks any hand-rolled UI chrome, custom component CSS, raw hexes, or inline styles outside `libs/basenative/` and `apps/basenative-framework/`.

## Scope

In:
- Reduce/zero `hex` and `inlineStyle` counts in `tools/ci/brand-ui-baseline.json` as files are migrated in `T910102`.
- Strengthen `tools/ci/brand-ui-guard.mjs` to enforce stricter checks against hand-rolled UI chrome and custom component CSS outside BaseNative roots.
- Keep CI guard passing cleanly in `tools/ci/guard.sh`.

Out:
- Modifying generated `brand.*.css`/`.json` files produced by `tools/brand/build.mjs`.

## Acceptance criteria

- [ ] `tools/ci/brand-ui-baseline.json` records reduced/zeroed hex and inlineStyle counts across all non-BaseNative UI files.
- [ ] `node tools/ci/brand-ui-guard.mjs` fails on regressions and passes on the repo.
- [ ] `bash tools/ci/guard.sh` passes cleanly.

## Metrics

Grandfathered `hex`, `bnPrefix`, `inlineStyle`, and `rootBrandOverride` counts reduced to 0 across non-BaseNative UI code.

## Links

- Guard: `tools/ci/brand-ui-guard.mjs`
- Baseline: `tools/ci/brand-ui-baseline.json`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Epics: `pm/EPICS.md`
