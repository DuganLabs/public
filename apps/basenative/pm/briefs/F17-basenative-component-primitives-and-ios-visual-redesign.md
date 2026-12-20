# F17 — BaseNative component primitives and iOS-foundation visual redesign

- status: accepted
- owner: tpm
- epic: E18
- cards: T910101
- priority: P0
- size: L
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren mandate, 2026-12-19

## Problem

Pages rendered across `libs/basenative/src/` and downstream domains still rely on inline template strings and minimal unstyled HTML instead of a cohesive library of reusable BaseNative component primitives implementing the iOS-foundation visual language in `docs/design-system/`. As a result, sites do not visibly feel like a unified iOS-foundation BaseNative design system and still invite hand-rolled CSS.

## Users

All visitors and owners across all 11 DuganLabs domains and every subdomain (`www`, `private.*`, hubs, portals, docs).

## Outcome

`libs/basenative/src/components.js` exports reusable semantic HTML component renderers (`bnNavbar`, `bnHero`, `bnCard`, `bnGroupedList`, `bnButton`, `bnBadge`, `bnField`, `bnAlert`, `bnSheet`, `bnFooter`, `bnSection`, `bnStatGrid`), and `styles.js`, `render.js`, `builder.js`, and `shell.js` compose strictly from those primitives using canonical unprefixed BaseNative tokens and the full iOS-foundation visual language.

## Scope

In:
- Add `libs/basenative/src/components.js` with reusable pure-HTML component renderers using canonical unprefixed tokens (`--color-*`, `--font-*`, `--spacing-*`, `--size-*`, `--material-*`, `--motion-*`, `--radius-*`).
- Refactor `libs/basenative/src/render.js`, `builder.js`, `shell.js`, and `styles.js` so every template and composite renders through `components.js`.
- Apply full `docs/design-system/` iOS-foundation styling: translucent Liquid Glass top bar (`backdrop-filter: blur(...) saturate(...)`), grouped/inset surface hierarchy, 11 Dynamic Type styles, 0.5px hairlines, capsule buttons, 44px touch targets, spring motion collapsing under `prefers-reduced-motion`, light/dark + increased contrast parity.
- Keep ADR 0008 strictly intact (`libs/basenative` never imports `libs/greenput`).

Out:
- Modifying `libs/basenative/src/auth/*` (protected owner passkey auth).
- Hardcoded hexes or retired `--bn-*` tokens.

## Acceptance criteria

- [ ] `libs/basenative/src/components.js` exports `bnNavbar`, `bnHero`, `bnCard`, `bnGroupedList`, `bnButton`, `bnBadge`, `bnField`, `bnAlert`, `bnSheet`, `bnFooter`, `bnSection`, and `bnStatGrid` with zero `--bn-*` prefixes and zero hardcoded hex colors.
- [ ] `render.js`, `builder.js`, and `shell.js` render every page template and composite through `components.js`.
- [ ] `styles.js` implements Liquid Glass bars, grouped/inset surfaces, 11 Dynamic Type styles, 0.5px hairlines, capsule buttons, 44px min touch targets, spring motion with `prefers-reduced-motion`, and light/dark + increased-contrast parity.
- [ ] All tests in `libs/basenative/test/*.test.mjs` and `libs/greenput/test/*.test.mjs` pass.
- [ ] ADR 0008 boundary holds (zero imports of `libs/greenput` from `libs/basenative`).

## Metrics

100% of BaseNative runtime templates and builder composites rendered through `components.js`; zero `--bn-*` or raw hexes in `components.js` and `styles.js`.

## Links

- ADR 0008: `docs/adr/0008-basenative-greenput-boundary.md`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Design system: `docs/design-system/README.md`
- Epics: `pm/EPICS.md`
