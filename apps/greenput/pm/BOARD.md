# GreenPut — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

- T32 — Dogfood: dl-leads send, bounce and complaint counters plus a /scorecard route for the private.duganlabs.com scorecard
  - epic: E14
  - priority: P1
  - why: source: dogfood (duganlabs brief F25) (found building duganlabs T27). The scorecard maths and gate exist (libs/greenput gate.js, scorecard.js) but dl-leads keeps no send counts, intake or unsubscribe latencies, and has no aggregate route. Touches services/leads, so the PR needs warren-approved. Also needs the T22 sender live first.
- T4 — TPM pass: next briefs from content.json and the README/PRD
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
- T9 — Consent ledger service
  - brief: F7
  - epic: E8
  - priority: P0
- T15 — Cookie consent on GreenPut: shared CMP, Consent Mode v2, GPC, Do Not Sell or Share
  - brief: F13
  - epic: E8
  - priority: P0
- T10 — TCPA written consent capture with versioned disclosures
  - brief: F8
  - epic: E9
  - priority: P0
- T11 — Opt-out, STOP and revocation by any reasonable means
  - brief: F9
  - epic: E9
  - priority: P0
- T12 — Quiet hours and Do Not Call gate before outbound
  - brief: F10
  - epic: E9
  - priority: P0
- T13 — Compliance audit log
  - brief: F11
  - epic: E9
  - priority: P1
- T16 — Privacy and communication preferences center
  - brief: F14
  - epic: E9
  - priority: P1
- T17 — Data subject requests with verification and deadline clock
  - brief: F15
  - epic: E9
  - priority: P1
- T18 — Retention schedules and TCPA record retention
  - brief: F16
  - epic: E9
  - priority: P2
- T19 — Lawful basis, records of processing, DPAs and service-provider terms
  - brief: F17
  - epic: E9
  - priority: P2
- T14 — Notice at collection and privacy policy generator (deferred)
  - brief: F12
  - epic: E9
  - priority: P3
- T20 — Sensitive personal information limits (deferred)
  - brief: F18
  - epic: E9
  - priority: P3
- T24 — Lead flows for private subdomains (TBD)
  - brief: F22
  - epic: E14
  - priority: P3
- T30 — Admin page on private.greenput.com
  - brief: F6
  - epic: E3
  - priority: P2
- T31 — Warren: F19 lawyer review of the double opt-in and confirmation email copy; the DOI flag stays off for every tenant until it's done
  - epic: E14
  - priority: P0
  - why: Warren-owned item (Chief, 2026-12-14). Nothing in code, config or content may set signup.doubleOptIn.enabled on any tenant until Warren records the review result here.

## Ready

- T22 — Email sending from notify.greenput.com
  - brief: F20
  - epic: E14
  - priority: P0
- T25 — [DONE] W1: Live Turnstile and a real lead in D1 from hipowerinc.com
  - brief: F23
  - epic: E13
  - priority: P1
  - size: S
  - why: First paid invoice, step 1. CAO executing.
- T29 — [VERIFIED] Guards: protected paths, gemma4 default, usage ledger, dedup/spam flags
  - brief: F27
  - epic: E13
  - priority: P1
  - size: M
  - why: Runs alongside W1. CAO executing.
- T28 — [VERIFIED] W4: Full end-to-end lead trail to paid invoice (T25-T27 integrated)
  - brief: F26
  - epic: E13
  - priority: P1
  - size: S
  - why: After W3. Closes E13.

## In Progress

## Review

- T3 — Serve /pm from the greenput Worker (pmUpstream behind createPrivateGate)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - pr: https://github.com/DuganLabs/public/pull/131
  - last: in_progress -> review by sem 2026-12-05 (pr opened)
- T21 — Email subscribe flow type with double opt-in
  - brief: F19
  - epic: E14
  - priority: P0
  - lane: openclaw@mini
  - pr: https://github.com/DuganLabs/public/pull/184
  - last: accepted -> review by sem 2026-12-14 (pr opened)
- T23 — One-click unsubscribe, suppression, bounces and complaints
  - brief: F21
  - epic: E14
  - priority: P0
  - lane: openclaw@mini
  - pr: https://github.com/DuganLabs/public/pull/185
  - last: accepted -> review by sem 2026-12-14 (pr opened)

## Done

- T27 — [VERIFIED] W3: Bilateral confirm, booking fee ($1), Stripe invoice via webhook
  - brief: F25
  - epic: E13
  - priority: P1
  - size: L
  - why: After W2. CAO executing.
  - pr: https://github.com/DuganLabs/public/pull/153
  - last: accepted -> in_progress -> review -> done by sem 2026-12-14 (#153 merged 745dfe1; verify-t27-bilateral passes on main)
- T26 — [VERIFIED] W2: Routing lookup and email + SMS notification to the pilot operator
  - brief: F24
  - epic: E13
  - priority: P1
  - size: M
  - why: After W1. CAO executing.
  - pr: https://github.com/DuganLabs/public/pull/145
  - last: accepted -> in_progress -> review -> done by sem 2026-12-14 (#145 merged 3621b10; verify-t26-routing passes on main)
- T1 — Apply the Dec 5 brand sheet (name, description, colors, OG, favicon, draft mark)
  - brief: F1
  - epic: E2
  - pr: https://github.com/DuganLabs/public/pull/84
- T2 — Owner area served only on private.greenput.com
  - brief: F2
  - epic: E3
  - pr: https://github.com/DuganLabs/public/pull/78
- T5 — Consumer login, portal, and live WebRTC chat
  - brief: F3
  - roadmap: R4
  - pr: https://github.com/DuganLabs/public/pull/61
  - decision: Chief, 2026-12-05
- T6 — Email verification and Twilio Verify recovery
  - brief: F4
  - roadmap: R5
  - pr: https://github.com/DuganLabs/public/pull/62
  - decision: Chief, 2026-12-05
- T7 — Unified consumer identity
  - brief: F5
  - roadmap: R6
  - pr: https://github.com/DuganLabs/public/pull/63
  - decision: Chief, 2026-12-05
