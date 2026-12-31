# F42 — Operate the shared GreenPut factory and authoritative merchant lifecycle

- status: in_progress
- owner: tpm
- epic: E24
- priority: P1
- tier: 3
- worker: CAO +1
- source: Owner product-factory planning, 2026-12-28

## Problem

The tenant Worker and GreenPut workspace can each render and stage work, but trusted runtime identity, multi-tenant CMS, provisioning readiness, provider ownership and the commercial ledger are not yet one operational journey.

## Users

Tenant owners, approved site editors, contractor operators and GreenPut platform administrators.

## Outcome

One working operator factory maps authorized tenants and workspaces explicitly, supports standard authorized publishing for every tenant and data-driven approved provisioning; synthetic provider and commercial receipts reconcile before a separately approved paid pilot.

## Scope

Cards T971006–008, T971010–011 and T971014; reuse prior configuration/rendering and consumer governance cards. T971014 is P2. No live release until existing gates and separate approval.

## Acceptance criteria

- [x] An operator uses two independent tenant editors and provisions two previously unknown synthetic tenants (editorial and commercial) without bespoke code or source commits.
- [ ] One explicit reviewed mapping controls identity, capabilities, hosts and activation; denied/stale operations have no side effects.
- [ ] Canonical v14 booking fee, customer-approved change orders and separate verified paid job reconcile end to end. Tenant-specific versioned integration config supports eligible at-cost or existing direct billed accounts, with transparent tradeoffs and no markup. HiPower validates the same workflow with a rate override; actual paid pilot acceptance remains separately approved.

## Metrics

Median setup time and manual steps, zero per-tenant source changes, independent revision and denied access results, exact reconciled cents and accepted merchant outcome.

## Links

- [Canonical plan](../../../../docs/architecture/product-factory-plan.md)
- [Owner journey and release evidence including T971016 and T971017](../../../../docs/architecture/greenput-owner-delivery.md)
