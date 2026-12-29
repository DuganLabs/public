# F26 — W4: One real lead through the whole path to a paid invoice

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E13
- cards: T28
- priority: P0
- size: S
- after: F23, F24, F25
- source: Chief, 2026-12-05 (the owner's revenue-first plan)
- prs: 

## Problem

A paid platform booking fee does not prove a customer paid a contractor. The complete feedback loop must connect acquisition to verified paid work.

## Users

GreenPut owner, pilot merchant and consenting homeowner.

## Outcome

One actual HiPower customer journey through intake, FSM-priced quote, confirmed appointment, separate merchant fee, work/change-order approval, contractor invoice, verified customer payment and receipt. HiPower is a pricing override, not a separate workflow. Synthetic/test-mode rehearsal precedes separately approved real operations.

## Scope

In: F23-F25, T971010/T971011/T971014; first-party attribution, verified offline payment as an alternative, version-specific customer change consent, actual net payment, spend if known and receipts.
Out: broad CRM expansion, unapproved customer messages or provider activity, exporting raw PII to Ads, unverified internal fee as customer payment.

## Acceptance criteria

- [ ] Trace one correlation ID from consented source (or explicit direct/unknown) to published service FSM and quote revision, booking, receiver fee/payment, job, any approved change order, completion, customer invoice and verified net amount paid to merchant.
- [ ] Prior agreed scheduled pricing is immutable; homeowner affirmatively approves exact scope and delta before invoice adjustment. Staff-recorded offline approvals distinguish actor/provenance.
- [ ] Provider-confirmed payment or independently verified offline payment is recorded; manual unverified paid, pending charge, refunded and genuinely settled states remain distinct. A verified offline payment is not forced through GreenPut.
- [ ] Provide redacted evidence with stable IDs and timestamps; show time-to-book, completion, net customer revenue, source spend/ROI when known and merchant fee separately. First-party analytics do not depend on optional separately approved provider export.
- [ ] First synthetic/test-mode proof; actual real merchant/customer and live provider activation require existing gates and specific approval. No mock receipt counts as real paid invoice.

## Metrics

Actual verified customer invoice paid, net receipts and source spend/ROI where known, fee reconciliation, elapsed time and completion; no claim of product-market fit from one journey.

## Links

- [Canonical plan](../../../../docs/architecture/product-factory-plan.md)
- [T971014](../cards/T971014.md)
