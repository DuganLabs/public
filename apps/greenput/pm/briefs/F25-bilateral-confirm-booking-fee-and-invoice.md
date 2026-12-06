# F25 — W3: Bilateral confirm, booking fee, and Stripe invoice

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

GreenPut makes money when a booking is confirmed by both sides. Today there is no confirmation, no fee and no invoice. Launch requires Stripe end to end; a manual payment path is not enough.

## Users

Homeowner and the pilot operator (both confirm), GreenPut owner (collects the fee).

## Outcome

A booking commits only when both the homeowner and the pilot operator confirm it. At commit, exactly one $1 fee is created for the pilot, added as a Stripe invoice item along with any pass-through infra lines, and the operator pays from a hosted Stripe invoice link. Webhook-confirmed payment is written to D1. This reuses the existing greenput-platform API Stripe integration; no new billing stack.

## Scope

In: bilateral confirmation; the booking-commit fee ($1 pilot, exactly one per confirmed booking); a Stripe Customer for HiPowerInc; a $1 invoice item per confirmed booking plus pass-through infra lines; a hosted Stripe invoice link; a webhook that records payment in D1 only after Stripe confirms it. Reuse the existing greenput-platform API Stripe integration.
Out: pricing beyond the $1 pilot, refunds and disputes, tax handling (todo after the first paid invoice).

## Acceptance criteria

- [ ] A booking commits only after both the homeowner and the pilot operator confirm; one-sided confirmation never commits.
- [ ] Commit creates exactly one fee per confirmed booking; repeat confirms, retries and races never create a second fee (idempotent, covered by tests).
- [ ] The pilot fee is $1, set in config, not hard-coded in more than one place.
- [ ] A Stripe Customer exists for HiPowerInc (created once, reused).
- [ ] Each confirmed booking adds one $1 invoice item to that Customer, plus any pass-through infra lines for the period, and the pilot operator receives a hosted Stripe invoice link.
- [ ] A Stripe webhook writes payment confirmation to D1; the invoice shows paid only after that webhook, never from a client callback alone.
- [ ] Payment keys come only from Doppler `duganlabs`; no card data touches DuganLabs code or logs. The existing greenput-platform API Stripe integration is reused.

## Metrics

Confirmed bookings, fees created per confirmed booking (must be 1), Stripe invoices paid (source: D1 booking, fee and invoice records plus Stripe webhook log).

## Links

- Epic: pm/EPICS.md (E13)
- Reuses: greenput-platform API Stripe integration.
- Payment path: Stripe (Customer, invoice items, hosted invoice link, webhook to D1).
- Tier 3: money path that needs judgment (brief-dispatch-policy rule 2).
