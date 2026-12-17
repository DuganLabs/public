# F29 — dl-leads send, bounce and complaint counters and a /scorecard route

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E14
- cards: T32
- priority: P1
- size: M
- after: F28
- source: dogfood (duganlabs brief F25), found building duganlabs T27

## Problem

The scorecard maths and the dogfood gate exist (`libs/greenput/src/scorecard.js`, `gate.js`, #189) but dl-leads keeps no send counts, no intake or unsubscribe latencies and has no aggregate route, so the private.duganlabs.com scorecard has nothing real to show. It also needs a live sender (F28).

## Users

The owner, reading the scorecard behind the passkey gate; SEM and CTO, running the F25 gate.

## Outcome

dl-leads exposes per-domain counters only, in the shape `buildScorecard` accepts, through the LEADS binding.

## Scope

In: counters in services/leads (sent, pending, confirmed, unsubscribed, suppressed, hardBounces, softBounces, complaints, flowErrors, intake and unsubscribe latencies), a read-only aggregate route reached only through the LEADS binding, tests. Touches services/leads (protected).
Out: the scorecard page on private.duganlabs.com (duganlabs T27); customer-facing SLAs; sending itself (F20, F28).

## Acceptance criteria

- [ ] The route returns rows that `buildScorecard` accepts unchanged; it rejects nothing by accident and returns no email address, name, hash or free text (`buildScorecard` already throws on unknown fields; a test feeds the real output through it).
- [ ] dl-leads still has no public route: a request not made through the LEADS binding gets no scorecard data.
- [ ] Counters come from real events (sends, mail events via /mail-event, intake and unsubscribe timing), with a test per counter. Rates show "no data" until there is a denominator.
- [ ] A migration, if any, is additive and listed as a protected path in the PR; the PR waits for warren-approved.
- [ ] Starts only after F28 (T34) is merged and a sender is live, so the counters are exercised by real sends.

## Metrics

Domains reporting counters: 0 today, target 11 of 11.

## Links

- libs/greenput/src/scorecard.js, gate.js; docs/runbooks/greenput-email-subscribe.md
- services/leads; duganlabs F25 (T27)
