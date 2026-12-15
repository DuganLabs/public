# F24 — Every coming-soon page moves to the GreenPut email-subscribe flow

- status: proposed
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

## Status on main (2026-12-14)

- #181 put the email signup on all 11 apexes through createTenant with no per-site form code. `libs/greenput/test/apex-signup.test.mjs` boots all 11 Workers and posts a no-JS signup through the real dl-leads Worker, and the Signup synthetic checks every apex. No apex code under apps/pendingbusiness or apps/pendingbusiness-app references a waitlist route. #186 added the footer badge. These cover the per-domain rollout cards T28 to T38 as far as the apex form goes; SEM verifies each card against the criteria above and moves it, TPM does not.
- Still open here: T26 (migrate existing dl-leads rows as pending and send one re-permission email). It needs the sender (greenput F28), double opt-in (T31, Warren's lawyer review) and counsel on the email copy, so it stays in Backlog.

## Metrics

Domains migrated out of 11, and re-permission confirmation rate (source: rollout cards and flow events).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: F23; greenput F19-F21; #133; dl-leads (`apps/leads`); each app's content.json.
