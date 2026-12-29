# F23 — W1: Live Turnstile and a real lead in D1 from hipowerinc.com

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E13
- cards: T25
- priority: P0
- size: S
- after: none (first step)
- source: Chief, 2026-12-05 (the owner's revenue-first plan)
- prs: 

## Problem

The revenue-first plan needs one real homeowner lead before anything can be routed, confirmed or invoiced. Lead intake must be protected by a live Turnstile check, and the first lead must come from hipowerinc.com into D1 (the `LEADS` binding behind `dl-leads`).

## Users

GreenPut owner (sees the first real lead), the homeowner who submits it.

## Outcome

hipowerinc.com accepts a lead only after a live Turnstile verification, and at least one real lead from hipowerinc.com is stored in D1.

## Scope

In: live Turnstile site key and server-side verification on the hipowerinc.com lead form; storing the verification result with the lead in D1; proof that one real lead landed.
Out: routing (F24), confirmation and fees (F25). Consent ledger and first-party source attribution are required for the approved test/real journey; use existing capabilities.

## Acceptance criteria

- [ ] The hipowerinc.com lead form renders a live (non-test) Turnstile widget, and the Worker verifies the token server-side before writing.
- [ ] A submission with a missing or failed token is rejected and never written to D1.
- [ ] The Turnstile result is stored with each lead row in D1.
- [ ] At least one real (non-test) lead from hipowerinc.com is present in D1, shown by row id and timestamp only, with no PII in the PR or logs.
- [ ] Keys come only from the Doppler `duganlabs` project; no secret values in code, PRs or logs.

- [ ] Correlate consented first-party source/campaign (or direct/unknown) with the exact published service FSM and intake/quote; do not export raw consumer data or invoke live providers merely for analytics.

## Metrics

Count of real hipowerinc.com leads in D1 (source: the `LEADS` D1 table).

## Links

- Epic: pm/EPICS.md (E13)
- Tier 3 because it is owner-direction work that needs judgment and live verification across Workers and Cloudflare (brief-dispatch-policy rule 2).
