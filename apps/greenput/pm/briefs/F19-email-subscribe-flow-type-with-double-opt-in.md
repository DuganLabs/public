# F19 — Email subscribe flow type with double opt-in

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E14
- blocked_on: CDO design acceptance criteria (UI brief, rule of 2026-12-05)
- cards: T21
- priority: P0
- size: M
- after: greenput F7
- regulation: CAN-SPAM 15 U.S.C. 7704; GDPR Art. 7(1) (proof of consent); CCPA notice at collection
- lawyer_review: yes (confirmation email copy)
- source: Chief, 2026-12-05 (the owner's direction: email subscribe as the basic GreenPut flow)
- prs: 

## Problem

GreenPut needs its most basic lead flow type: a person enters an email address to hear more. Today each site posts to `/api/lead` in `libs/coming-soon` and dl-leads stores the address with no confirmation, so typos, bots and addresses entered by someone else all end up on the list, and there is no proof of consent.

## Users

Visitors to any DuganLabs or GreenPut-hosted site; site owners; GreenPut as the lead platform.

## Outcome

A GreenPut flow type, run on GreenPut's state-machine engine, with these states: submitted, pending confirmation, confirmed, unsubscribed, suppressed. A subscriber counts as a lead only after clicking the confirmation link, and every step is written to the consent ledger (greenput F7).

## Scope

In: flow definition and state machine, an intake API reached over a service binding (the pattern of the `LEADS` binding), Turnstile verification, a signed single-use confirmation token with expiry, the confirmation page, ledger events, per-site list and source tagging, owner view of subscribers by state.
Out: sending infrastructure (F20), unsubscribe and suppression (F21), site rollout (duganlabs F24).

## Acceptance criteria

- [ ] Submitting the form creates a pending record and sends one confirmation email. No marketing email goes out before confirmation.
- [ ] The confirmation token is signed, single-use and expires (proposed 7 days). Expired or reused tokens show a clear page with a resend option that is rate-limited.
- [ ] Turnstile must pass before any email is sent, and resends are rate-limited per address and per IP.
- [ ] Ledger records for request, confirmation and expiry hold the site, disclosure version, page URL, timestamp, IP and user agent. dl-leads (or its GreenPut successor) holds only confirmed subscribers.
- [ ] Re-subscribing a suppressed or unsubscribed address goes through double opt-in again and never bypasses suppression on bounces or complaints.
- [ ] The owner sees subscriber counts by state per site on private.greenput.com, behind the passkey gate.
- [ ] Standard Design ACs apply; CDO design ACs attached before Ready.

## Metrics

Confirmation rate (confirmed over submitted), time to confirm, and bot submissions blocked (source: state-machine events and the ledger).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: greenput F7 (ledger), F20 (sending), F21 (unsubscribe); `libs/coming-soon` lead form (`/api/lead`, render.js); `apps/leads` (dl-leads, `LEADS` binding); Turnstile (`infra/cloudflare/turnstile.tf`).
