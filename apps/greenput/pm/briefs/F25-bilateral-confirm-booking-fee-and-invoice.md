# F25 — W3: Confirmed booking and canonical merchant fee

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E13
- cards: T27
- priority: P0
- size: L
- after: F24
- source: Chief, 2026-12-05 (the owner's revenue-first plan: Twilio and Stripe at launch)
- prs: 

## Problem

The legacy pilot invoice/reversal design is not the canonical commercial lifecycle. Warren affirmed canonical v14 on Dec 28, 2026: rate exception only, not separate mechanisms.

## Users

Homeowner, receiving merchant, GreenPut platform operator.

## Outcome

A qualified appointment is committed via mutual confirmation or the approved schedule-aware flow. The receiving merchant is charged once per lead/workspace at its configured fee through the canonical platform PaymentIntent; HiPower has its configured pilot rate. A plain accept, reschedule in the same workspace, withdrawal before booking or an unconfirmed booking is not a new fee. No homeowner booking deposit. Ordinary cancellation/no-show/undo/withdrawal after booking retains the fee; proven fraud or platform fault may reverse it.

## Scope

Reconcile legacy root booking/ledger to the canonical GreenPut model in [T971010](../cards/T971010.md), including automated collection with a saved card for self-booking, pause after failed/processing collection, provider-authoritative reconciliation and separate actual customer invoice/payment. No real charge during staging.

## Acceptance criteria

- [ ] Confirmed qualifying booking records one fee per lead/receiving workspace at the configured rate, including applicable priority discount; retry, same-shop rebooking and races never add a fee.
- [ ] Both staff and homeowner self-booking collect without manual Collect/card update when a saved card and configured provider are ready. Failure is actionable, pending and pauses delivery; no new booking when blocked.
- [ ] No booking deposit or normal cancellation refund; privacy withdrawal stops the relevant access independently from fees. Fraud/platform fault reverses only via approved durable reconciliation.
- [ ] Merchant booking-fee PaymentIntent is not the homeowner's service invoice; verified settlement and refunds recorded independently, with no PII, credentials or card data in evidence.
- [ ] Test-mode only until real provider/pilot approval. Keep historical code and ledger evidence intact.

## Metrics

Confirmed bookings, unique fees per receiver, collection latency/failure and reconciliation; homeowner-paid invoice evidenced separately in F26.

## Links

- [Canonical fee billing](../../../greenput-platform/workspace/docs/billing-lead-fees.md)
- [Factory plan](../../../../docs/architecture/product-factory-plan.md)
