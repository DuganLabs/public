# F24 — W2: Routing lookup and email notification to the pilot contractor

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E13
- cards: T26
- priority: P0
- size: M
- after: F23
- source: Chief, 2026-12-05 (the owner's revenue-first plan)
- prs: 

## Problem

A stored lead earns nothing until it reaches a contractor. GreenPut needs a routing lookup that picks the pilot contractor for a lead and tells them by email.

## Users

Pilot contractor (receives the lead), GreenPut owner.

## Outcome

Each new eligible lead is matched to the pilot contractor by a routing lookup, and the contractor gets one email notification for it.

## Scope

In: routing lookup (lead to pilot contractor), one email notification per routed lead, a routed status on the lead.
Out: multi-contractor routing, SMS or calls (TCPA work in E9 is deferred), confirmation and fees (F25).

## Acceptance criteria

- [ ] A routing lookup maps an eligible lead to the pilot contractor and records the match on the lead.
- [ ] The pilot contractor receives exactly one email per routed lead; a retry does not send a duplicate.
- [ ] A lead that matches no contractor is marked unrouted and sends nothing.
- [ ] The pilot contractor's contact details live only in config or Doppler, never in the repo, PRs or logs.
- [ ] Tests cover match, no match and retry without a duplicate email.

## Metrics

Routed leads and emails sent per lead (source: D1 lead status and the send log).

## Links

- Epic: pm/EPICS.md (E13)
- Tier 3: owner-direction revenue path that needs judgment (brief-dispatch-policy rule 2).
