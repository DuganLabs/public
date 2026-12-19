# F13 — Single domain brand config driving www and all subdomains + basenative.com unification

- status: proposed
- owner: tpm
- epic: E16
- cards: T419204
- priority: P1
- size: M
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

Today subdomains (private.*, docs, legacy /site workers, owner hubs) can declare independent theme colors and custom stylesheets, causing visible brand drift across domains (e.g., basenative.com #f5c518 vs private.basenative.com/docs and /site #e8920a).

## Users

Visitors, developers reading BaseNative docs, and the owner across all 11 DuganLabs domains.

## Outcome

One domain brand config drives www, private.*, and every other subdomain automatically via @basenative/* tokens; basenative.com and private.basenative.com (/docs, /site, /pm) share one unified BaseNative theme with zero custom CSS.

## Scope

In: Shared single-brand-config contract in libs/basenative consuming apps/<domain>/content.json (or canonical domain brand config) across www and private.* workers; unify basenative.com and private.basenative.com (/docs, /site); automated tests asserting identical resolved brand tokens across apex and subdomains.
Out: t4bs, duganlabs, warrendugan, and remaining app migrations (tracked in their own E16 cards).

## Acceptance criteria

- [ ] One canonical domain brand config resolves tokens identically for www, private.*, docs, owner hubs, portals, boards, and legal/preferences.
- [ ] basenative.com public site and private.basenative.com (/docs, /site, /pm) render from the single canonical BaseNative brand config with zero #f5c518 vs #e8920a drift.
- [ ] Zero custom UI code or one-off CSS outside @basenative/* on basenative.com and private.basenative.com.
- [ ] CDO design ACs recorded before Ready and CDO +1 obtained before merge.
- [ ] Automated tests verify apex and subdomain resolved brand tokens match and repo CI is green (owner-free verification).

## Metrics

0 brand-token mismatches between basenative.com and private.basenative.com; 100% BaseNative token sourcing.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0011: `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
