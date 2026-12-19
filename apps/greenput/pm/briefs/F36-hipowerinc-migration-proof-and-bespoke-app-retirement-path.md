# F36 — Migration proof: migrate HiPowerInc onto GreenPut-driven BaseNative builder & document bespoke app retirement

- status: proposed
- owner: tpm
- epic: E17
- cards: T683951
- priority: P1
- size: M
- lane: cao
- tier: 3
- worker: CAO +1
- depends_on: greenput/T462819, greenput/T591734
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

Until a real production customer site is migrated onto the GreenPut + BaseNative builder, the zero-monorepo-app architecture is unproven and bespoke apps/<business> directories remain the default.

## Users

HiPowerInc visitors/leads, GreenPut operators, and DuganLabs engineering.

## Outcome

hipowerinc.com is served end-to-end from GreenPut tenant config + BaseNative builder with verified parity, and a clear documented retirement playbook exists for bespoke apps/<business> folders.

## Scope

In: Represent hipowerinc.com completely as GreenPut tenant config data; verify rendering, brand tokens, lead submission, Turnstile, and consent v2 parity against existing apps/hipowerinc/www; switch/prove serving path; document bespoke apps/<business> retirement path and update docs/greenput/onboarding-micro-site.md.
Out: Deleting non-customer studio apps (duganlabs, basenative, t4bs, warrendugan, etc.) or renaming live Workers (ADR 0009 D2 stays deferred).

## Acceptance criteria

- [ ] hipowerinc.com renders 100% from GreenPut tenant config + BaseNative builder with verified visual, brand, lead-form, Turnstile, and consent v2 parity.
- [ ] Owner-free automated synthetic/integration checks confirm hipowerinc.com health, lead flow, and consent behavior.
- [ ] CDO visual parity sign-off recorded before merge.
- [ ] Retirement path for bespoke apps/<business> directories is documented and docs/greenput/onboarding-micro-site.md is updated to point to zero-monorepo GreenPut onboarding.

## Metrics

1 production customer site (hipowerinc.com) live on GreenPut + BaseNative builder; documented retirement path for bespoke apps/<business> folders.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Architecture spec: `docs/architecture/basenative-builder-greenput-generator.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
