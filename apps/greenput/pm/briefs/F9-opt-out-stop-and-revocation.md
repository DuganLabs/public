# F9 — Opt-out, STOP handling, and revocation by any reasonable means

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E9
- cards: T11
- priority: P0
- size: M
- after: F7, F8
- regulation: TCPA 47 CFR 64.1200(a)(10) (FCC 2024 revocation order), 64.1200(d); CTIA/10DLC messaging principles
- lawyer_review: yes (keyword list, 10-business-day window)
- source: Chief, 2026-12-05 (the owner's compliance direction)
- prs: 

## Problem

Consumers can revoke consent in any reasonable way (reply STOP or similar words, email, a voice request, a web form). GreenPut has Twilio in the stack (#62, Verify) but no inbound opt-out handling or propagation to contractors.

## Users

Consumers; contractors (must stop contacting); GreenPut owner.

## Outcome

Any revocation, on any channel, is recorded in the ledger within minutes and blocks all further marketing contact by GreenPut and every contractor that received the lead, honored within the legal window.

## Scope

In: Twilio inbound SMS webhook for opt-out keywords (STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT, REVOKE, OPT OUT, plus reasonable free text flagged for review), one confirmation text, email unsubscribe link, web revoke form, owner-logged manual revocation (voice), propagation to contractors.
Out: Preferences center UI (F14).

## Acceptance criteria

- [ ] Keyword replies create a revoke event in F7 and send at most one confirmation message with no marketing content.
- [ ] Free-text replies that may mean opt-out are queued for owner review within 24 hours, and treated as revoked until reviewed.
- [ ] Revocation propagates to every contractor that received the lead (webhook or portal flag), and the contractor's acknowledgement is logged.
- [ ] Revocations are honored no later than 10 business days (target: immediately for GreenPut-originated contact).
- [ ] Internal do-not-contact list is checked by F10 before every outbound.
- [ ] Twilio webhook signatures are verified; secrets come only from Doppler.

## Dependencies

F7, F8; Twilio account/messaging service (greenput-platform API, #62); dl-leads; contractor delivery path.

## Metrics

Median time from revocation to block (source: ledger timestamps). Contacts after revocation (target 0).

## Links

- Epic: pm/EPICS.md
