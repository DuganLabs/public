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

The plan succeeds only when one real lead has gone end to end and produced a paid invoice.

## Users

GreenPut owner.

## Outcome

One real lead went from hipowerinc.com intake through routing and bilateral confirmation to a paid $1 invoice, with every step recorded.

## Scope

In: one real end-to-end run on production and the evidence trail.
Out: volume, marketing, more contractors.

## Acceptance criteria

- [ ] One real lead has a recorded trail: intake (F23), routing plus email and Twilio SMS (F24), bilateral confirm, one fee and a Stripe-paid invoice written to D1 by webhook (F25).
- [ ] The invoice is marked paid only from a Stripe webhook confirmation written to D1.
- [ ] The evidence (record ids and timestamps, no PII) is linked from this brief.
- [ ] Once this is done, the SEM tells Chief, and the deferred epics (E8, E9, E10, E11, the rest of E12) come back for TPM review.

## Metrics

First paid invoice: yes or no (source: the F25 invoice record).

## Links

- Epic: pm/EPICS.md (E13)
- Tier 3: production verification and judgment (brief-dispatch-policy rule 2).
