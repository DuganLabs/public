# F2 — Owner area only on private.pendingbusiness.com

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R2
- epic: E3
- cards: T2
- prs: 

## Problem

The pendingbusiness Worker still keeps the owner hub on the apex /app (apexOwner in apps/pendingbusiness/src/index.js), because private.pendingbusiness.com is a separate app.

## Users

The owner.

## Outcome

Every owner page for PendingBusiness lives on private.pendingbusiness.com, behind the shared passkey login, like the other DuganLabs domains. Nothing private stays on the apex.

## Scope

In: mount the hub and leads view inside private.pendingbusiness.com, and make apex /app a 301 to it.
Out: changes to the app itself.

## Acceptance criteria

- [ ] apex /app answers 301 to https://private.pendingbusiness.com/
- [ ] Leads and the hub load on private.pendingbusiness.com after passkey sign-in
- [ ] apexOwner is removed from apps/pendingbusiness/src/index.js

## Metrics

none

## Links

- `apps/pendingbusiness/src/index.js`
- `libs/coming-soon/src/gate.js`
