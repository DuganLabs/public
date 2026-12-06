# F25 — W3: Bilateral confirm, booking fee, invoice preview and payment path

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E13
- cards: T27
- priority: P0
- size: L
- after: F24
- source: Chief, 2026-12-05 (the owner's revenue-first plan)
- prs: 

## Problem

GreenPut makes money when a booking is confirmed by both sides. Today there is no confirmation, no fee and no invoice.

## Users

Homeowner and pilot contractor (both confirm), GreenPut owner (collects the fee).

## Outcome

A booking commits only when both the homeowner and the contractor confirm it. At commit, exactly one fee is created ($1 during the pilot), and the contractor can preview the invoice and pay it.

## Scope

In: bilateral confirmation, the booking-commit fee ($1 pilot, exactly one per confirmed booking), an invoice preview and a payment path.
Out: pricing beyond the $1 pilot, refunds and disputes, tax handling (todo after the first paid invoice).

## Acceptance criteria

- [ ] A booking commits only after both the homeowner and the contractor confirm; one-sided confirmation never commits.
- [ ] Commit creates exactly one fee per confirmed booking; repeat confirms, retries and races never create a second fee (idempotent, covered by tests).
- [ ] The pilot fee is $1, set in config, not hard-coded in more than one place.
- [ ] The contractor can see an invoice preview showing the booking and the $1 fee before paying.
- [ ] A payment path exists from the invoice to a recorded payment, and the invoice shows paid only after the payment provider confirms it.
- [ ] Payment keys come only from Doppler `duganlabs`; no card data touches DuganLabs code or logs.

## Metrics

Confirmed bookings, fees created per confirmed booking (must be 1), invoices paid (source: D1 booking, fee and invoice records).

## Links

- Epic: pm/EPICS.md (E13)
- Payment provider: todo (CAO proposes; anything that costs money goes to Chief first).
- Tier 3: money path that needs judgment (brief-dispatch-policy rule 2).
