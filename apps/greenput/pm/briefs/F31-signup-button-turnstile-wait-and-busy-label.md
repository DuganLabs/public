# F31 — Signup button: Turnstile wait state and matching busy label (T21 polish)

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +0
- epic: E14
- cards: T38
- priority: P2
- size: XS
- source: CDO QA recheck, Dec 14, 2026, relayed by SEM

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

- [ ] While an interactive Turnstile challenge is waiting, the button shows a waiting or verify state, or restores its idle label and enabled state. It does not stay on "Subscribing…".
- [ ] The idle and busy labels match. Needs CDO copy AC: the CDO decides the wording before this is built.
- [ ] `libs/basenative/test/signup-submitting.test.mjs` still passes, with a case for the challenge wait.

## Metrics

none

## Links

- libs/basenative/src/render.js (signup submit handler)
- greenput T21, F19
