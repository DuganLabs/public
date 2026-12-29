# F10 - Reconcile authoritative bank data without moving funds

- status: proposed
- owner: tpm
- epic: E24
- priority: P2
- tier: 3
- worker: CAO +1
- source: Owner product-factory planning, 2026-12-28

## Problem

Current account-balance observations are insufficient for authoritative transaction, freshness, disconnection and reconciliation state.

## Users

Approved invited treasury members and owner.

## Outcome

Consented isolated account mappings and transaction evidence reconcile in sandbox; uncertain or revoked records remain unavailable and no funds move.

## Scope

T971015 P2 independent, sandbox-first. Preserve account ownership, explicit consent, token isolation, and separate regulated/provider approval; no fund movement.

## Acceptance criteria

- [ ] Sandbox transaction sync, deduplication, history, reauthentication/disconnection and stale evidence are reconciled with explicit uncertainty and isolated customer mapping.

## Metrics

Cursor convergence, replay/dedup and stale/removed state, no cross-member disclosures or transfers.

## Links

- [Canonical plan](../../../../docs/architecture/product-factory-plan.md)
