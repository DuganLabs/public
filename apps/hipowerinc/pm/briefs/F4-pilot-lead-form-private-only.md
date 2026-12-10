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

hipowerinc.com is the plain coming-soon page: no form, no badge, no public route into the lead pipeline. The same form (name, phone, service, ZIP, email, consent, SMS opt-in, Turnstile) is served at private.hipowerinc.com/lead-form behind the owner passkey login and posts to the same dl-leads pipeline.

## Scope

In: content.privateForm in libs/coming-soon (page, intake, hub card, gate paths), hipowerinc content.json, the signup synthetic (closed-apex check).
Out: Turnstile widget changes (the widget already covers private.hipowerinc.com), the onboarding flow for the pilot operator.

## Acceptance criteria

- [ ] hipowerinc.com/ serves no form#lead, no Turnstile and no pilot badge
- [ ] POST hipowerinc.com/api/lead answers 404
- [ ] private.hipowerinc.com/lead-form redirects to /login when signed out and shows the form when signed in
- [ ] A submission from the private form reaches dl-leads with source hipowerinc

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pulls
