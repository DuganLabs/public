# F3 — Unify warrendugan.com and private.warrendugan.com/site on 100% BaseNative

- status: proposed
- owner: tpm
- epic: E16
- cards: T748302
- priority: P1
- size: M
- lane: sem
- tier: 3
- worker: SEM +1
- depends_on: basenative/T419204
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

warrendugan.com renders crimson (#c8102e) while private.warrendugan.com/site serves a warm editorial paper/rust/amber legacy site with custom CSS outside BaseNative.

## Users

Visitors to warrendugan.com and Warren on private.warrendugan.com.

## Outcome

warrendugan.com and private.warrendugan.com/site share one canonical brand config and render 100% from BaseNative with zero bespoke CSS.

## Scope

In: Migrate apps/warrendugan/private (/site) to the shared BaseNative single-brand-config and @basenative/* components; remove legacy custom theme CSS; preserve all content and passkey auth gate.
Out: Editorial copy rewrites unrelated to BaseNative migration.

## Acceptance criteria

- [ ] warrendugan.com and private.warrendugan.com (/site, /pm) consume one canonical domain brand config with zero crimson vs paper/rust/amber drift.
- [ ] Zero custom UI code or one-off CSS remains outside @basenative/* in apps/warrendugan/*.
- [ ] CDO design ACs recorded before Ready and CDO +1 obtained before merge.
- [ ] Automated tests and repo CI pass (owner-free verification).

## Metrics

0 legacy/custom CSS overrides in apps/warrendugan/private; 100% BaseNative rendering.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
