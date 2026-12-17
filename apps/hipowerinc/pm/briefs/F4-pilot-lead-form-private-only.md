# F4 — Pilot lead form only behind the private.hipowerinc.com login

- status: review
- owner: tpm
- tier: 0
- worker: CAO +0
- cards: T8

## Problem

The GreenPut pilot lead form sat on the public apex while GreenPut is in private alpha.

## Users

The owner, testing the pilot end to end before the pilot operator is onboarded.

## Outcome

hipowerinc.com is the plain coming-soon page with the standard email signup (amended 2026-12-14: #181 restored it on purpose, under E14, email signup on every apex). The pilot form (name, phone, service, ZIP, email, consent, SMS opt-in, Turnstile) is served at private.hipowerinc.com/lead-form behind the owner passkey login and posts to the same dl-leads pipeline.

## Scope

In: content.privateForm in libs/greenput and libs/basenative (page, intake, hub card, gate paths), hipowerinc content.json, the signup synthetic (closed-apex check).
Amended 2026-12-14 (SEM triage, after #181): the apex keeps the standard email signup (form#lead posting to /api/lead, email only, no pilot fields). The pilot form stays at private.hipowerinc.com/lead-form behind the owner login. #181 made privateForm no longer imply form:false, and dl-leads routes a new row to a contractor only for a pilot request (phone, service or ZIP), so an apex signup never becomes a contractor lead, booking or fee.
Out: Turnstile widget changes (the widget already covers private.hipowerinc.com), the onboarding flow for the pilot operator.

## Acceptance criteria

- [ ] ~~hipowerinc.com/ serves no form#lead, no Turnstile and no pilot badge~~ Superseded 2026-12-14 by the amended criterion below.
- [ ] hipowerinc.com/ serves the standard email signup: form#lead with an email input and Turnstile, and no pilot fields (name, phone, service, ZIP, SMS opt-in) and no pilot badge. `libs/greenput/test/apex-signup.test.mjs` and the Signup synthetic cover it.
- [ ] ~~POST hipowerinc.com/api/lead answers 404~~ Superseded 2026-12-14.
- [ ] POST hipowerinc.com/api/lead takes an email-only signup (a no-JS POST 303s to /?joined=1), and an apex signup is never routed to a contractor.
- [ ] private.hipowerinc.com/lead-form redirects to /login when signed out and shows the form when signed in Verified signed in with the svc-test-owner test account (#283), never Warren (Chief, 2026-12-16).
- [ ] A submission from the private form reaches dl-leads with source hipowerinc

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pulls
