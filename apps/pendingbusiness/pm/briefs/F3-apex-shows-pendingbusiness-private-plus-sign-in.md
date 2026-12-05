# F3 — Apex shows "PendingBusiness. Private." plus sign-in

- status: accepted
- owner: product-manager
- roadmap: R4
- cards: T5
- decision: Chief, 2026-12-05

## Problem

pendingbusiness.com still asks visitors to request an invitation. `apps/pendingbusiness/content.json` sets `cta` to "Request an invitation" on the shared lead form. The brand description is already "PendingBusiness. Private."

## Users

Visitor. Owner, who signs in.

## Outcome

The apex does not offer the invitation lead form. It shows "PendingBusiness. Private." plus sign-in.

## Scope

In: the public pendingbusiness.com page. Remove the invitation lead form and show the brand line plus sign-in.
Out: the private app at private.pendingbusiness.com (`apps/pendingbusiness-app`).

## Acceptance criteria

- [ ] pendingbusiness.com does not render the invitation lead form (cta "Request an invitation")
- [ ] The apex shows "PendingBusiness. Private." and a sign-in

## Metrics

none

## Links

- `apps/pendingbusiness/content.json`
- Lead form: `libs/coming-soon/src/render.js` (`signupForm`; `form: false` omits it)
- Sign-in: footer "Log in" and `/login` in `libs/coming-soon/src/render.js`
