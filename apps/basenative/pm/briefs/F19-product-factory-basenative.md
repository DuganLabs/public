# F19 — One semantic component and asset registry for the product factory

- status: in_progress
- owner: tpm
- epic: E24
- priority: P1
- tier: 3
- worker: CDO +1
- source: Owner product-factory planning, 2026-12-28

## Problem

The proven root renderer and nested SSR/visual editor still diverge in representation and asset lifecycle; a candidate showcase is not integrated into the ordinary owner publication path.

## Users

BaseNative consumers, GreenPut owners and developers.

## Outcome

A single validated component/asset and manifest contract produces the same owner preview and approved publication on both existing renderer consumers.

## Scope

T971009. Preserve ADR 0008 boundary, existing package API and published public/private experience. No per-tenant styling or release.

## Acceptance criteria

- [ ] One validated component/asset contract is shared by both existing renderer consumers, apps, docs and editor/preview/revision paths.
- [ ] A generic showcase for all eleven DuganLabs products, truthful maturity and distinct art, can be configured in the ordinary draft, explicitly approved, published and rolled back; no special tenant paths or private data.

## Metrics

Zero bespoke tenant CSS/app work, component parity and retained accessibility behavior; no screenshot-count targets.

## Links

- [Canonical plan](../../../../docs/architecture/product-factory-plan.md)
