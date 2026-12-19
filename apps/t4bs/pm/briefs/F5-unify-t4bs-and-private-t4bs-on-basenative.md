# F5 — Unify t4bs.com and private.t4bs.com on 100% BaseNative (theme + game UI composites)

- status: proposed
- owner: tpm
- epic: E16
- cards: T582913
- priority: P1
- size: L
- lane: cao
- tier: 3
- worker: CAO +1
- depends_on: basenative/T419204
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

t4bs.com renders a hot pink (#c4168a) public landing while private.t4bs.com renders a custom dark espresso/amber (#0C0B09/#E8920A) game with bespoke UI code outside BaseNative.

## Users

T4BS visitors, players on private.t4bs.com, and the owner on /owner/pm.

## Outcome

Both t4bs.com and private.t4bs.com share one canonical domain brand config and render 100% from BaseNative tokens, elements, components, and composites, with missing game UI patterns promoted into BaseNative.

## Scope

In: Unify t4bs.com and private.t4bs.com onto one brand config; promote reusable game UI patterns into BaseNative composites/components; replace custom CSS/UI in apps/t4bs/private and apps/t4bs/www with 100% @basenative/*; keep existing gameplay mechanics and tests green.
Out: Changing core T4BS puzzle rules or poker-stake gameplay logic.

## Acceptance criteria

- [ ] t4bs.com and private.t4bs.com (game + /owner/*) consume the exact same canonical domain brand config with zero theme drift.
- [ ] Missing reusable game UI patterns (boards, tiles, stake controls, modals/sheets) are extracted into BaseNative components/composites.
- [ ] Zero custom UI code, one-off CSS, or rogue themes remain outside @basenative/* in apps/t4bs/*.
- [ ] CDO design ACs recorded before Ready and CDO +1 obtained before merge.
- [ ] All automated game/UI tests and repo CI pass (owner-free verification).

## Metrics

0 custom non-BaseNative UI/CSS files in apps/t4bs/*; 100% token parity between t4bs.com and private.t4bs.com.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
