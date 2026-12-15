# F31 — Signup button: Turnstile wait state and matching busy label (T21 polish)

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +0
- epic: E14
- cards: T38
- priority: P2
- size: XS
- source: CDO QA recheck, Dec 14, 2026, relayed by SEM
- design_ac: CDO copy AC provided (CDO, 2026-12-14); see Acceptance criteria

## Problem

The CDO's recheck of greenput/T21 (PR #216) passed, with two nits in `libs/basenative/src/render.js`:
1. While an interactive Turnstile challenge is waiting, the submit button stays on "Subscribing…" and disabled.
2. The idle label reads "Request access" (the default CTA for private-beta sites) while the busy label says "Subscribing…".

## Users

Visitors signing up on a tenant apex.

## Outcome

The button tells the visitor when it is waiting on verification, and its idle and busy labels match.

## Scope

In: the submit button states and labels in the shared signup script in `libs/basenative/src/render.js`.
Out: Turnstile configuration, and the double opt-in flow.

## Acceptance criteria

- [ ] Idle label: "Request access".
- [ ] Busy label: "Requesting…", replacing "Subscribing…" so the verb matches. The button is disabled with aria-busy="true".
- [ ] While the Turnstile challenge is pending, the label is "Verifying…" and the button stays disabled. Polite helper text under the widget reads "Complete the check above to continue."
- [ ] When the Turnstile token arrives, the button moves to "Requesting…" automatically, without a second click.
- [ ] On error, restore "Request access" plus the existing assertive alert.
- [ ] On success, keep "You're on the list" until T31.
- [ ] Design AC (CDO): every state change is announced exactly once.
- [ ] Design AC (CDO): no layout shift between labels; reserve width for the longest label.
- [ ] Design AC (CDO): the disabled state keeps at least 3:1 contrast against the page.
- [ ] `libs/basenative/test/signup-submitting.test.mjs` still passes, with a case for the challenge wait.

## Metrics

none

## Links

- libs/basenative/src/render.js (signup submit handler)
- greenput T21, F19
