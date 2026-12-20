# F39 — Visual redesign and component reuse across all private apps and GreenPut platform UIs

- status: accepted
- owner: tpm
- epic: E18
- cards: T910102
- priority: P0
- size: L
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren mandate, 2026-12-19

## Problem

Even after PR #470 updated brand palettes across the repo, `apps/duganlabs/private`, `apps/warrendugan/private`, `apps/pendingbusiness/private`, `apps/t4bs/private`, and `apps/greenput-platform/workspace/apps/{marketing,platform}` still contain hand-rolled HTML, inline styles, and raw hex values outside BaseNative components.

## Users

Owners and customers using all `private.*` subdomains and GreenPut platform/marketing apps.

## Outcome

Every `private.*` app and GreenPut platform UI replaces bespoke CSS, raw hexes, and inline styles with canonical BaseNative tokens and iOS-foundation component classes/surfaces.

## Scope

In:
- Audit and replace bespoke CSS, raw hex colors, and inline styles in `apps/t4bs/private/{index.html,src/bn/views/layout.js,functions/s/[id].js}` and `apps/greenput-platform/workspace/apps/{marketing/assets/css/gp4.css,marketing/src/worker/*,platform/src/routes/*}`.
- Align `apps/{duganlabs,warrendugan,pendingbusiness,t4bs}/private` navigation, grouped lists, cards, forms, and dialogs with canonical BaseNative iOS-foundation classes and tokens.

Out:
- Modifying protected owner passkey auth in `libs/basenative/src/auth/*`.
- Live DNS or production D1 cutover (covered in E19).

## Acceptance criteria

- [ ] Bespoke hex colors and inline `style=` UI attributes in `apps/t4bs/private` and `apps/greenput-platform/workspace/apps/{marketing,platform}` are replaced with canonical BaseNative tokens and component classes.
- [ ] All affected apps pass lint, check, test, and build targets via Nx.
- [ ] `node tools/ci/brand-ui-guard.mjs` passes with reduced/zeroed baseline entries.

## Metrics

Zero bespoke UI hex/inlineStyle counts in migrated `private.*` and GreenPut platform UI files.

## Links

- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Design system: `docs/design-system/README.md`
- Baseline: `tools/ci/brand-ui-baseline.json`
- Epics: `pm/EPICS.md`
