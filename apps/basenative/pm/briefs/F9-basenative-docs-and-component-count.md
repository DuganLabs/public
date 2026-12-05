# F9 — BaseNative docs and component-count consistency

- status: proposed
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T13
- priority: P3
- size: S
- lane: cao
- source: CDO design audit, 2026-12-05

## Problem

`apps/basenative-framework/workspace/DESIGN.md` says `--bn-*` is retired. `packages/theme/README.md` still describes a `--bn-*` ladder, and the framework README still calls `@basenative/theme` the `--bn-*` bridge. Coming-soon still ships those aliases (basenative/F5). The public idea line in `apps/basenative/content.json` and the framework README say 47 accessible components. The product vision and the `@basenative/components` description say 52, which matches 52 `index.js` files under `packages/components/src/<name>/`. PR #107 set the vision to 52 and left the other lines. `design-system.baseline.json` records 499 DS009 occurrences.

## Users

Developer, reading the docs or basenative.com. Owner.

## Outcome

One written rule for `--bn-*`, and one component count that comes from the registry or is tested against it. The DS009 baseline does not grow.

## Scope

In: the docs that state the count or the `--bn-*` rule, and a build-time or test check against `packages/components/src/registry.js` (or the component `index.js` files it registers).
Out: editing `content.json` in this brief's filing. The idea line changes when the count check lands. Burning down all 499 DS009 occurrences.

## Acceptance criteria

- [ ] One written rule on `--bn-*`: kept as a documented bridge, or removed everywhere.
- [ ] The component count shown for BaseNative is derived from the components registry at build time, or it is hardcoded and a test checks it against the registry.
- [ ] The DS009 baseline count shrinks and never grows. The PR reports the numbers.

## Metrics

`apps/basenative-framework/workspace/design-system.baseline.json` (`occurrences`).

## Links

- `apps/basenative-framework/workspace/DESIGN.md`
- `apps/basenative-framework/workspace/packages/theme/README.md`
- `apps/basenative-framework/workspace/packages/components/src/registry.js`
- `apps/basenative-framework/workspace/design-system.baseline.json`
- https://github.com/DuganLabs/public/pull/107
