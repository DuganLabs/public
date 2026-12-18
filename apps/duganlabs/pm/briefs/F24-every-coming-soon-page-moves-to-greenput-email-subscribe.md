# F24 — Every coming-soon page moves to the GreenPut email-subscribe flow

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E14
- cards: T26, T28, T29, T30, T31, T32, T33, T34, T35, T36, T37, T38
- priority: P1
- size: L
- after: F23
- regulation: CAN-SPAM (existing unconfirmed addresses aren't mailed); GDPR Art. 7(1)
- lawyer_review: yes (re-permission email to existing signups)
- source: Chief, 2026-12-05 (the owner's direction: email subscribe as the basic GreenPut flow)
- prs: 

## Problem

Each domain collects signups through its own form and dl-leads one-offs (and PendingBusiness has its own waitlist route, which #133 is moving onto dl-leads). That leaves eleven slightly different flows with no double opt-in, unsubscribe or suppression.

## Users

Visitors and existing signups on every domain; the owner.

## Outcome

Every coming-soon landing page uses the shared subscribe component and GreenPut flow. Existing dl-leads signups are migrated as unconfirmed and get at most one re-permission email, and the ad hoc endpoints are retired.

## Scope

In: one rollout card per domain app on this board (T28-T38), migration of existing dl-leads rows to the GreenPut flow as pending, one lawyer-approved re-permission email, retiring `/api/lead` one-offs, PendingBusiness waitlist convergence with #133 (#133 lands first and the waitlist then moves to the flow, with no duplicate path).
Out: private-subdomain flows (greenput F22).

## Acceptance criteria

- [ ] Each domain app's rollout card closes only when its landing page uses the shared component, a test signup confirms end to end, and its old form path is removed.
- [ ] Existing signups get no marketing until they confirm. The single re-permission email is sent once, through F20, with one-click unsubscribe.
- [ ] The PendingBusiness waitlist runs through the GreenPut flow after #133, with no second write path left behind.
- [ ] dl-leads stops receiving direct writes from sites, and its remaining role is documented in the runbook (F25).
- [ ] Rollout order: greenput, then duganlabs and basenative, then the rest.

## Status on main (2026-12-14, re-scoped after SEM triage)

- The endpoint: the apex form is `form#lead` posting to `/api/lead`. That is the GreenPut signup vertical's intake (`libs/greenput` `createTenant`, through the `LEADS` binding into dl-leads; docs/greenput/onboarding-micro-site.md), not an old per-site path. F19 and F23 describe the same `/api/lead` intake. So "the old form path is removed" means the old per-site form code and one-off endpoints are gone, and the shared `/api/lead` stays.
- Apex part done by #181: all 11 apexes serve the shared signup with no per-site form code, and `apex-signup.test.mjs` and the Signup synthetic cover them. #186 added the footer badge.
- Not met yet, per rollout card T28 to T38: an end-to-end subscribe, confirm and unsubscribe through the GreenPut flow on that site. That needs mail sending (greenput T22, with the sender declared on the tenants by greenput T34) and double opt-in turned on, which waits for greenput T31 (Warren's go on the final consent copy). Until then double opt-in is off everywhere and the mailer sends nothing, so no confirm is possible. Each rollout card carries `after: greenput/T22, greenput/T31` and stays in Backlog.
- PendingBusiness: the PendingBusiness app still serves `POST /api/waitlist` (`apps/pendingbusiness-app/workspace/worker/src/routes/waitlist.ts`, which inserts into its own `waitlist` table). Retiring it is pendingbusiness/T9 (brief pendingbusiness F7), sequenced after greenput T22, greenput T31 and duganlabs T31.
- T26 (migrate existing dl-leads rows as pending and send one re-permission email) needs the sender, double opt-in and counsel on the email copy, so it stays in Backlog.

## Metrics

Domains migrated out of 11, and re-permission confirmation rate (source: rollout cards and flow events).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: F23; greenput F19-F21; #133; dl-leads (`apps/leads`); each app's content.json.
