# F14 — Audit all remaining apps (pendingbusiness, greenput, all 11 domains) and extract missing BaseNative patterns

- status: proposed
- owner: tpm
- epic: E16
- cards: T815629
- priority: P1
- size: L
- lane: cao
- tier: 3
- worker: CAO +1
- depends_on: basenative/T419204
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

Beyond the 4 known mismatches, apps such as pendingbusiness/private and greenput-platform may still carry bespoke CSS, inline styles, or custom UI primitives outside BaseNative.

## Users

Every visitor, contractor, customer, and owner across all 11 DuganLabs domains and subdomains.

## Outcome

100% of remaining DuganLabs web properties render exclusively from BaseNative tokens, elements, components, and composites using each domain's single brand config.

## Scope

In: Full-monorepo UI/CSS audit across all 11 domains and subdomains; extract missing reusable patterns into BaseNative; replace non-BaseNative UI/CSS in pendingbusiness, greenput, and all remaining apps; verify zero theme drift.
Out: CI enforcement guard (tracked separately in duganlabs/F38).

## Acceptance criteria

- [ ] Complete audit inventory of every web property across all 11 domains and subdomains documenting all remaining non-BaseNative UI/CSS.
- [ ] All missing reusable UI patterns are promoted into BaseNative tokens, elements, components, or composites with tests.
- [ ] pendingbusiness, greenput (marketing/platform/portal), and all remaining apps render 100% from @basenative/* with zero rogue CSS or themes.
- [ ] CDO design ACs recorded before Ready and CDO +1 obtained before merge.
- [ ] All unit/integration tests and repo CI pass (owner-free verification).

## Metrics

0 non-BaseNative UI/CSS exceptions across all 11 domains and subdomains.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
