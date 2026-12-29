# F24 — W2: Routing lookup and email + SMS notification to the pilot operator

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E13
- cards: T26
- priority: P0
- size: M
- after: F23
- source: Chief, 2026-12-05 (the owner's revenue-first plan: Twilio and Stripe at launch)
- prs: 

## Problem

A stored lead earns nothing until it reaches a contractor. GreenPut needs a routing lookup that picks the pilot operator for a lead and tells them by email and SMS the moment it routes.

## Users

The pilot operator (the only lead recipient for HiPowerInc during the pilot), GreenPut owner.

## Outcome

Each new eligible lead is matched to the pilot operator by a routing lookup. The operator is notified once through an approved configured channel; email-only until SMS is separately authorized and eligible. This reuses the existing greenput-platform API Twilio integration; no new SMS stack.

## Scope

In: routing lookup (lead to the pilot operator), one notification per approved channel per routed lead, a routed status on the lead, and a check that `TWILIO_FROM_NUMBER` is registered for A2P 10DLC or toll-free before any live send. Reuse the existing greenput-platform API Twilio integration.
Out: multi-operator routing, voice calls (the TCPA engine in E9 stays deferred), confirmation and fees (F25).

## Acceptance criteria

- [ ] A routing lookup maps an eligible lead to the pilot operator and records the match on the lead.
- [ ] The moment a lead routes, the pilot operator receives the permitted email and, only where the approved tenant messaging configuration permits, one SMS; retry never duplicates.
- [ ] A lead that matches no operator is marked unrouted and sends nothing.
- [ ] Before the first live SMS, CAO verifies that `TWILIO_FROM_NUMBER` has A2P 10DLC or toll-free registration, and records the result in the brief. If registration is missing or pending, that is a stop-list item for the owner; no unregistered number is used to send.
- [ ] The pilot operator's contact details live only in config or Doppler, never in the repo, PRs or logs.
- [ ] Tests cover match, no match and retry without a duplicate email or SMS, using the existing greenput-platform API Twilio integration.

## Metrics

Routed leads, emails sent per lead, and SMS sent per lead (source: D1 lead status and the send log).

## Links

- Epic: pm/EPICS.md (E13)
- Reuses: greenput-platform API Twilio integration.
- Tier 3: owner-direction revenue path that needs judgment (brief-dispatch-policy rule 2).
