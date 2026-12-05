# F10 — Pre-contact compliance gate: quiet hours and Do Not Call scrubbing

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T12
- priority: P0
- size: M
- after: F7, F9
- regulation: TCPA 47 CFR 64.1200(c)(1) (8am-9pm local), 64.1200(c)(2) (National DNC), state mini-TCPA laws (e.g., FL, OK)
- lawyer_review: yes (state rules table, DNC vendor terms)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

Nothing stops a marketing call or text from going out at 7 a.m. local time or to a number on the National Do Not Call Registry or our internal list.

## Users

Contractors and GreenPut staff placing outbound contact; consumers.

## Outcome

Every outbound marketing call or text from GreenPut systems passes one gate: valid consent (F7), not revoked (F9), inside allowed hours for the recipient's location, and scrubbed against DNC lists.

## Scope

In: gate function in greenput-api, recipient time zone from area code plus address, state-specific hours table, National DNC scrub (subscription required, scrub at least every 31 days), internal DNC list, deny reasons logged to F11.
Out: Contractors' own dialers (contract terms in F17; we expose the check API).

## Acceptance criteria

- [ ] Outbound outside 8am-9pm recipient local time is blocked; states with stricter windows use the stricter rule from a reviewed table.
- [ ] Numbers on the National DNC list are blocked unless a valid PEWC or established business relationship applies, and the deciding record is logged.
- [ ] The DNC data is no more than 31 days old; a stale list blocks all marketing outbound and alerts the owner.
- [ ] Every allow/deny decision is written to the audit log (F11) with the reason.
- [ ] The DNC subscription cost is flagged to CFO before purchase (spend needs approval).

## Dependencies

F7, F9, F11; greenput-api outbound paths; Twilio; a DNC data source (SAN subscription, cost TBD).

## Metrics

Outbound attempts blocked by reason (source: audit log).

## Links

- Epic: pm/EPICS.md
