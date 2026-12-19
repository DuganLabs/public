# F37 — Unify duganlabs.com and private.duganlabs.com/site on 100% BaseNative

- status: proposed
- owner: tpm
- epic: E16
- cards: T639147
- priority: P1
- size: M
- lane: sem
- tier: 3
- worker: SEM +1
- depends_on: basenative/T419204
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

duganlabs.com uses indigo (#3730a3) while private.duganlabs.com/site still serves a dark espresso/amber legacy site with custom CSS outside BaseNative.

## Users

Visitors to duganlabs.com and the owner using private.duganlabs.com (/site, /pm, /leads).

## Outcome

duganlabs.com and private.duganlabs.com/site render 100% from BaseNative with the single canonical DuganLabs brand config and zero legacy custom CSS.

## Scope

In: Migrate apps/duganlabs/private (/site) to the shared BaseNative single-brand-config and @basenative/* components; remove custom/legacy theme CSS; preserve all routes and auth gates.
Out: Changing /pm portfolio functionality or leads D1 schema.

## Acceptance criteria

- [ ] duganlabs.com and private.duganlabs.com (/site, /pm, /leads) render from the single canonical DuganLabs brand config (zero indigo vs espresso/amber drift).
- [ ] Zero custom UI code or one-off CSS remains outside @basenative/* in apps/duganlabs/*.
- [ ] CDO design ACs recorded before Ready and CDO +1 obtained before merge.
- [ ] Automated tests (including svc-test-owner read-only check where applicable) and repo CI pass (owner-free verification).

## Metrics

0 legacy/custom CSS overrides in apps/duganlabs/private; 100% BaseNative rendering.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
