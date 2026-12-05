# F5 — Dogfood BaseNative on the DuganLabs sites

- status: accepted
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T7, T8, T9
- priority: P1
- size: L
- lane: cao then sem
- source: CDO design audit, 2026-12-05

## Problem

The Dec 5 audit found the shared landing, login, and owner pages render from `libs/coming-soon/src/styles.js` with their own token names, no `data-bn` markup, and `--bn-*` aliases. `apps/basenative-framework/workspace/DESIGN.md` says `--bn-*` is retired. basenative.com itself does not use BaseNative components. The two real consumers are behind the 3.3.0 workspace: `apps/t4bs-game` depends on `@basenative/components` ^2.3.0, and `apps/pendingbusiness-app/workspace/apps/site` on ^0.11.1. The audit also recorded three dark surfaces in use (`#0b0c0e`, `#0F0E0C`, `#0C0B09`). The sites say "Built on BaseNative".

## Users

Developer. Visitor. Owner.

## Outcome

The shared chrome uses BaseNative tokens and components, the token names agree with one written rule, and the two app consumers are on the 3.x line.

## Scope

In: three cards. T7 maps tokens and resolves the `--bn-*` rule. T8 switches coming-soon onto BaseNative tokens and a first set of components. T9 upgrades t4bs-game and pendingbusiness-app.
Out: a new visual language. Landing screenshots stay within an agreed tolerance of the brand sheet.

## Acceptance criteria

- [ ] T7 (S): a token map and a test. Coming-soon tokens map 1:1 onto BaseNative `--color-*` and `--spacing-*` roles, drift is listed, and `--bn-*` aliases are removed or the DESIGN.md / theme README contradiction is one written rule.
- [ ] T8 (M): coming-soon consumes `@basenative/components/tokens.css` and at least button, field, checkbox, card, and site-footer from BaseNative (fix the component in BaseNative, not the page). Landing screenshots are pixel-compared to the brand sheet with agreed tolerances. Page weight stays one inlined or cached request, at most the current weight plus 10 KB.
- [ ] T9 (S): t4bs-game and pendingbusiness-app are on the 3.x line, ds-lint DS009 and DS010 are clean for touched files, and a visual diff is attached.
- [ ] Brand contrast tests in `brand.test.mjs` still pass. No React or JSX. The baseline ds-lint count does not grow.

## Metrics

`libs/coming-soon/test/brand.test.mjs` and the ds-lint baseline (`apps/basenative-framework/workspace/design-system.baseline.json`).

## Links

- `libs/coming-soon/src/styles.js`
- `libs/coming-soon/src/render.js`
- `apps/basenative-framework/workspace/DESIGN.md`
- `apps/basenative-framework/workspace/packages/theme/README.md`
- `apps/t4bs-game/package.json`
- `apps/pendingbusiness-app/workspace/apps/site/package.json`
