# F2 — Owner area only on private.t4bs.com

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R2
- epic: E3
- cards: T2
- prs: 

## Problem

The t4bs Worker still keeps the owner hub on the apex /app (apexOwner in apps/t4bs/src/index.js), because private.t4bs.com is a separate app.

## Users

The owner.

## Outcome

Every owner page for T4BS lives on private.t4bs.com, behind the shared passkey login, like the other DuganLabs domains. Nothing private stays on the apex.

## Scope

In: mount the hub and leads view inside private.t4bs.com, and make apex /app a 301 to it.
Out: changes to the game itself.

## Acceptance criteria

- [ ] apex /app answers 301 to https://private.t4bs.com/
- [ ] Leads and the hub load on private.t4bs.com after passkey sign-in
- [ ] apexOwner is removed from apps/t4bs/src/index.js

## Metrics

none

## Links

- `apps/t4bs/src/index.js`
- `libs/coming-soon/src/gate.js`
