# F7 — Consent ledger service

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +1
- epic: E8
- cards: T9
- priority: P0
- size: L
- after: none (foundation)
- regulation: TCPA 47 CFR 64.1200(a)(2), (f)(9); GDPR Art. 7(1), Art. 5(2); CCPA 11 CCR 7004
- lawyer_review: yes (record fields, retention)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

Leads enter through the shared lead form (`libs/coming-soon`, stored by `dl-leads` in D1 via the `LEADS` binding) and GreenPut signup and waitlist forms. Nothing today records *what* a person agreed to, *which* disclosure they saw, or *when they withdrew*. Every TCPA, CCPA and GDPR feature below needs one append-only source of truth for consent.

## Users

GreenPut owner (proves consent on dispute), trade contractors (receive only consented leads), consumers (their choices are honored everywhere).

## Outcome

An append-only consent ledger (D1, owned by GreenPut) that every capture surface writes to and every outbound or sharing path reads before acting.

## Scope

In: schema, write API (service binding, like `LEADS`), read/check API, event types (grant, revoke, expire, re-consent), disclosure-version table, per-purpose and per-seller rows.
Out: UI (F8, F14), outbound gating logic (F10), cookie consent storage (F13 writes here).

## Acceptance criteria

- [ ] Each record stores: subject ID (pseudonymous), channel(s) (call, SMS, email), purpose, seller/contractor ID, disclosure version ID, page URL, timestamp (UTC), IP, user agent, capture method, and the Turnstile verification result when present.
- [ ] Records are append-only. A revocation is a new event, not an update or delete; current state is derived.
- [ ] `check(subject, channel, purpose, seller)` returns allow/deny plus the record IDs that justify it, under 50 ms p95 inside the Worker.
- [ ] Disclosure text is stored by version with a content hash; a record can never point at mutable text.
- [ ] Erasure (F15) removes or irreversibly pseudonymizes contact fields while keeping the minimal proof-of-consent stub that F16 says to retain; documented and lawyer-reviewed.
- [ ] No raw PII in logs; tests cover grant, revoke, re-grant and expiry.
- [ ] Follow-up from F21 (moved 2026-12-14): unsubscribe, suppression, bounce and complaint events are written to the consent ledger. Today they go to the `consent_events` stand-in (migration 0006 and 0007).

## Dependencies

`apps/leads` (dl-leads D1 and the `LEADS` binding pattern), `libs/coming-soon` lead form, GreenPut signup/waitlist forms, Turnstile on those forms.

## Metrics

Share of new leads with a complete consent record (target 100%, source: the ledger vs dl-leads counts).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
