# F38 — CI guard blocking custom non-BaseNative UI, one-off CSS, and subdomain theme drift

- status: proposed
- owner: tpm
- epic: E16
- cards: T904318
- priority: P1
- size: S
- lane: sem
- tier: 3
- worker: SEM +1
- depends_on: basenative/T419204, t4bs/T582913, duganlabs/T639147, warrendugan/T748302, pendingbusiness/T726415, basenative/T815629
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

Without an automated CI gate, future PRs can re-introduce custom CSS, inline theme colors, or divergent subdomain styles outside BaseNative.

## Users

All engineering agents (CAO, SEM) and CDO maintaining 100% BaseNative compliance.

## Outcome

CI automatically fails any PR that introduces non-BaseNative UI/CSS or subdomain brand-config drift on any DuganLabs web property.

## Scope

In: Static + config CI guard in tools/ci/ checking all apps/* web properties for non-BaseNative stylesheets, raw theme color overrides, and subdomain brand-config divergence; fixture-backed unit tests (pass + fail cases); wire into CI workflow.
Out: Modifying app visual designs (already completed in prerequisite E16 cards).

## Acceptance criteria

- [ ] CI guard fails on custom non-BaseNative CSS/UI files, rogue theme hex/token overrides, or subdomain brand configs that diverge from their domain's single brand config.
- [ ] Guard passes cleanly on main after all E16 migrations land (zero unapproved allowlist entries).
- [ ] Unit tests verify both positive (clean BaseNative app) and negative (rogue CSS / mismatched subdomain theme) detection.
- [ ] Wired into repo CI verify workflow with owner-free automated verification.

## Metrics

0 custom non-BaseNative UI/CSS regressions merged to main.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
