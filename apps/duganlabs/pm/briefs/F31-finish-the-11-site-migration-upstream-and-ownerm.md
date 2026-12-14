# F31 — Finish the 11-site migration: upstream and ownerMount sites, then duganlabs (ADR 0008 P5b, P5c)

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +2
- cards: T55, T56
- prs: https://github.com/DuganLabs/public/pull/178, https://github.com/DuganLabs/public/pull/174
- epic: E14
- priority: P0
- size: L
- after: F27
- source: Chief, 2026-12-14 (Warren: GreenPut foundation first; ADR 0008)

## Problem

ADR 0008 P0 to P5a are on main: libs/basenative and libs/greenput exist, and hipowerinc, boxsized, theduganhouse, visitnorthwood and warrenmd run on createTenant. Six sites are still on the legacy coming-soon kit: basenative, greenput, warrendugan, pendingbusiness, t4bs (P5b, upstream and ownerMount sites) and duganlabs (P5c, calls createPrivateGate directly). Until they move, "all 11 sites on one platform" is false, and email signup (E11) and consent (E8) would have to ship twice.

## Users

The owner, who wants one platform under every domain. Visitors, who get the same footer credit, consent and lead behavior everywhere. SEM and CAO, who get one code path to maintain.

## Outcome

All 11 apex sites and their private.<domain> areas are served through createTenant or createSite from libs/greenput and libs/basenative. No site imports libs/coming-soon for page rendering.

## Scope

In: P5b (basenative, greenput, warrendugan, pendingbusiness, t4bs; keep the /site, /docs and /owner proxies) as T55 and P5c (duganlabs) as T56, one site per PR, with the ADR 0008 checks for each. Pure code moves: no Worker, route, D1 binding, Doppler or deploy.json rename (those stay in E12 F29).
Out: retiring libs/coming-soon (F32), converging greenput-platform (P7, separate ADR), any new UI.

## Acceptance criteria

- [ ] For each site, the apex and private curl checks from ADR 0008 pass and the apex HTML is unchanged apart from the shared footer credit (snapshot test).
- [ ] /site, /docs and /owner proxies still work on basenative, greenput, warrendugan, pendingbusiness and t4bs.
- [ ] duganlabs private legacy site still works after P5c.
- [ ] The signup synthetic (tools/synthetic) is green for every site after its PR, and no deploy.json, wrangler or Doppler name changes.
- [ ] Changes under protected paths wait for the owner approval gate, with a list of them in the PR.
- [ ] Every PR is revertible with git revert (ADR 0008); no Worker, route, D1, Doppler or deploy.json value changes, and any such rename waits for its own blue/green card with rollback in E12 F29.
- [ ] The libs/greenput to libs/basenative boundary check stays green.

## Metrics

Sites on createTenant or createSite: 5 of 11 on 2026-12-14, target 11 of 11.

## Links

- docs/adr/0008-basenative-greenput-boundary.md
- https://github.com/DuganLabs/public/pull/170 (P5a)
