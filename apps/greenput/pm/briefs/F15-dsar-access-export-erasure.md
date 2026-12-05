# F15 — Data subject requests: access, export, correction and erasure with verification and deadline clock

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T17
- priority: P1
- size: L
- after: F7, F11
- regulation: CCPA 1798.105, .106, .110, .130 (45 days, +45 extension), 11 CCR 7060-7062 (verification); GDPR Art. 12(3) (one month), 15, 16, 17, 20
- lawyer_review: yes (verification standards, exceptions)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

There is no way to receive, verify, track, or fulfill a request to know, export, correct or delete personal data, and data is spread across dl-leads, the consent ledger, GreenPut D1s and contractors.

## Users

Consumers; GreenPut owner who must answer on time.

## Outcome

An intake form plus an owner queue that verifies identity, starts a deadline clock (45 days CCPA, one month GDPR, whichever is shorter applies), gathers data from every store, and fulfills or documents an exception, with contractors instructed to do the same.

## Scope

In: intake form and toll-free/email intake path, identity verification (match to contact on file via Twilio Verify/email code), request types, deadline clock with alerts at 15 and 5 days left, data map of stores, export (JSON/CSV, machine-readable), erasure job, correction, contractor/subprocessor deletion notices, audit entries.
Out: Fully automated erasure in third-party systems (notices only).

## Acceptance criteria

- [ ] Requests are verified to the standard the lawyer sets; unverifiable requests get a documented response.
- [ ] Each request has a visible clock in the owner view; overdue requests alert the owner, and extensions are recorded with the reason sent to the consumer.
- [ ] Export covers every store in the data map and is delivered securely (signed link, expiring).
- [ ] Erasure removes or pseudonymizes personal data in every GreenPut store and sends deletion instructions to each contractor/subprocessor that received it, logging acknowledgements.
- [ ] Legal exceptions (e.g., keeping a TCPA consent stub, F16) are applied from a reviewed list and recorded.
- [ ] Every step writes to F11.
- [ ] Design ACs apply; CDO design ACs attached before Ready.

## Dependencies

F7, F11, F16, dl-leads D1, greenput-platform D1s, consumer identity, Twilio Verify (#62), contractor delivery path.

## Metrics

Requests completed on time (target 100%), median days to close.

## Links

- Epic: pm/EPICS.md
