# F21 — One-click unsubscribe, suppression list, and bounce and complaint handling

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E14
- cards: T23
- priority: P0
- size: M
- after: F19, F20
- regulation: RFC 8058; CAN-SPAM 15 U.S.C. 7704(a)(3)-(4) (opt-out honored within 10 business days, link working 30 days after send); GDPR Art. 7(3), 21(3)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's direction: email subscribe as the basic GreenPut flow)
- prs: 

## Problem

Without one-click unsubscribe and a suppression list, people keep getting mail after opting out, mailbox providers throttle us, and CAN-SPAM's opt-out rules are broken.

## Users

Subscribers; site owners; GreenPut operations.

## Outcome

One click unsubscribes immediately with no login. Hard bounces and complaints suppress the address across every GreenPut list. Every change is written to the consent ledger and checked before each send.

## Scope

In: an RFC 8058 POST endpoint and an HTTPS GET landing page with a confirm button (so link scanners can't unsubscribe someone by visiting the URL), a global suppression list keyed by a hash of the email, bounce and complaint events from Cloudflare Email Sending, ledger events, and a link from the unsubscribe page to the preferences center (greenput F14).
Out: per-topic preferences (greenput F14). Out, moved 2026-12-14 after SEM triage: writing each event to the consent ledger (F7) and the audit log (F11). Those move to follow-up ACs on F7 and F11. Enabling bounce and complaint intake (MAIL_EVENTS_SECRET in Doppler) is greenput T35.

## Acceptance criteria

- [ ] A POST to the List-Unsubscribe URL with `List-Unsubscribe=One-Click` unsubscribes with no further step and returns 200. A GET shows a one-button confirm page.
- [ ] Unsubscribes take effect immediately (well inside CAN-SPAM's 10 business days), and links keep working for at least 30 days after each send.
- [ ] Hard bounces and spam complaints add the address to global suppression. Soft bounces suppress after a set number of repeats (proposed 3).
- [ ] Every send checks suppression first, and a suppressed address is never mailed, including by the confirmation flow.
- [ ] The suppression list stores hashed addresses only, so suppression still works after an erasure request (greenput F15).
- [ ] ~~Each event is written to the ledger (F7) and the audit log (F11).~~ Moved 2026-12-14 to follow-up ACs on F7 (T9) and F11 (T13); today the events go to the `consent_events` ledger stand-in.
- [ ] Screenshots of the unsubscribe confirm page, the "You're unsubscribed" page and the resubscribe state are attached to the PR, at 375 and 1280, light and dark. They stay required.

## Design acceptance criteria

- [ ] One-click unsubscribe (RFC 8058 POST) works with no page and no login. The footer link lands on a branded page that says "You're unsubscribed from <site>".
- [ ] That page offers "Resubscribe", which runs the full double opt-in again; it never re-adds the address silently.
- [ ] A suppressed address that's submitted on the form gets the same "Check your inbox" message and is re-added only after confirmation.
- [ ] The page states what was unsubscribed (which site) and links to the privacy policy.
- [ ] No tracking pixels or third-party scripts appear on the unsubscribe or suppression pages.

## Metrics

Unsubscribe success rate, time to suppression, and complaint rate (source: ledger and sending events).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Follow-ups: greenput T35 (MAIL_EVENTS_SECRET and bounce intake); F7 and F11 follow-up ACs.
- Depends on: F19, F20; greenput F7, F11, F14, F15; dl-leads.
