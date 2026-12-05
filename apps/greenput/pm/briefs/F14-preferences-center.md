# F14 — Privacy and communication preferences center

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T16
- priority: P1
- size: M
- after: F7, F9, F13
- regulation: TCPA revocation; CCPA opt-out and limit rights; GDPR Art. 7(3) (withdraw as easily as given)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

Consumers have no single place to see and change what they agreed to: channels, sellers, cookies, sale/share and sensitive-data use.

## Users

Consumers with a GreenPut lead or consumer account (#61, #63 identity).

## Outcome

A preferences page, reachable from every message and footer, where a consumer can view and change every consent and opt-out, with changes taking effect everywhere via the ledger.

## Scope

In: page on greenput.com (signed-in via consumer identity, or by a one-time link sent to the contact on file), per-channel and per-seller toggles, sale/share and limit-sensitive toggles, cookie choices, history of their own consent events.
Out: DSAR requests (F15 links from here).

## Acceptance criteria

- [ ] Withdrawing is as easy as granting: one action per item, no extra steps.
- [ ] Changes write to F7 immediately and propagate to contractors via F9.
- [ ] Access without an account uses a short-lived signed link to the email or phone on file; no other personal data is shown without verification.
- [ ] Shows the person's consent history (date, disclosure version, seller).
- [ ] Design ACs apply; CDO design ACs attached before Ready.

## Dependencies

F7, F9, F13, consumer identity (#61, #63), Twilio Verify (#62).

## Metrics

Preference changes per month and propagation failures (source: audit log).

## Links

- Epic: pm/EPICS.md
