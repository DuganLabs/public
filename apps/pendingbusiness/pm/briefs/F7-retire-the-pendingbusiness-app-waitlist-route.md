# F7 — Retire POST /api/waitlist on the PendingBusiness app

- status: proposed
- owner: tpm
- tier: 1
- worker: CAO +1
- epic: E14
- cards: T9
- priority: P1
- size: S
- after: greenput T22, greenput T31, duganlabs T31
- source: SEM triage, 2026-12-14 (duganlabs F24 PendingBusiness waitlist criterion)

## Problem

duganlabs F24 requires that the PendingBusiness waitlist runs through the GreenPut flow with no second write path left behind. The pendingbusiness.com apex already uses the shared email signup (#181), but the PendingBusiness app still serves `POST /api/waitlist` (`apps/pendingbusiness-app/workspace/worker/src/index.ts` routes it to `routes/waitlist.ts`), which inserts into its own `waitlist` table in the app's D1. That is a second write path.

## Users

Visitors who sign up; the owner, who reads signups from dl-leads.

## Outcome

No signup is written anywhere except the GreenPut flow in dl-leads, and the app's waitlist route is gone or answers as retired.

## Scope

In: find every caller of `POST /api/waitlist` (the app's own UI and tests), move any caller to the GreenPut signup, remove the route and its tests, and decide what happens to the existing `waitlist` rows (they are personal data; exporting or migrating them is a separate decision for Chief, and nothing is deleted without it).
Out: the apex signup (done by #181); pendingbusiness F3 (T5) hero changes; migrating existing dl-leads rows (duganlabs T26).
Starts after mail sends and double opt-in can be on, so the GreenPut flow can confirm end to end.

## Acceptance criteria

- [ ] `grep -rn "api/waitlist"` finds no route handler and no caller in apps/pendingbusiness-app, apart from git history.
- [ ] Any UI that posted to the waitlist posts to the GreenPut signup (`/api/lead`) instead, or is removed, and the PR lists which.
- [ ] A request to `POST /api/waitlist` no longer writes a row (404 or 410), shown by a test.
- [ ] Existing `waitlist` rows are untouched, and the PR says how many there are (a count only, no personal data).
- [ ] The apex signup on pendingbusiness.com still works: `apex-signup.test.mjs` and the Signup synthetic stay green.

## Metrics

Write paths for PendingBusiness signups: 2 today (the apex signup and /api/waitlist), target 1.

## Links

- apps/pendingbusiness-app/workspace/worker/src/routes/waitlist.ts
- duganlabs F24; docs/greenput/onboarding-micro-site.md
