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

## Design ACs (UI briefs)

CDO design ACs, 2026-12-14.

- [ ] Standard ACs 1–10 apply. The page uses the BaseNative shell with the greenput brand and the same footer as greenput.com.
- [ ] Each email list has one toggle with a visible list or site name and its state in text ("Subscribed" or "Unsubscribed").
- [ ] Channels, sellers, sale/share, limit-sensitive-data and cookie choices each get their own fieldset and legend, with the same toggle style.
- [ ] Each change takes one action with no confirmation step, so withdrawing consent is as easy as granting it.
- [ ] "Unsubscribe from all" sits after the lists, takes one action and is confirmed in place.
- [ ] Each save shows an inline confirmation through aria-live polite, such as "Saved: unsubscribed from T4BS", and focus stays on the control.
- [ ] A failed save shows an inline error, reverts the toggle and offers a retry.
- [ ] Resubscribing shows "Check your inbox to confirm" and keeps the toggle off until the double opt-in is confirmed. It never re-adds an address silently.
- [ ] A suppressed address can't be resubscribed here, and the page says so without revealing why to anyone unverified.
- [ ] No analytics, pixels or third-party scripts load beyond what's strictly needed.
- [ ] The page is noindex and has no shared caching. It shows only a masked address until the signed link or sign-in is verified. An expired or invalid link shows a branded page with one "Send a new link" action.
- [ ] Consent history shows as a list or table of date, disclosure version and seller. At 375px it stacks or scrolls inside its own box, with no page-level scroll.
- [ ] Toggles use native checkbox or switch semantics, work with Space, are at least 24x24 (44 is the target), and show state by text or shape, not color alone.
- [ ] Focus follows the visual order with a :focus-visible ring of at least 3:1 and no focus trap.
- [ ] Text contrast is at least 4.5:1 and toggle boundaries at least 3:1, in light and dark. prefers-reduced-motion turns off toggle animation.
- [ ] With no JS, each section saves by form POST and shows the same confirmation.
- [ ] Every email footer, the site footer and the F21 unsubscribe page link here.
- [ ] Screenshot QA covers the default, saved, error, resubscribe-pending and expired-link states at 375 and 1280, in light and dark, using test data only.

## Dependencies

F7, F9, F13, consumer identity (#61, #63), Twilio Verify (#62).

## Metrics

Preference changes per month and propagation failures (source: audit log).

## Links

- Epic: pm/EPICS.md
