# F5 — Portfolio roll-up at private.duganlabs.com/pm

- status: proposed
- owner: tpm
- roadmap: R3
- epic: E5
- cards: T7
- prs: 
- source: SEM request, 2026-12-05

## Problem

The cross-app rollup exists only as the generated root BOARD.md. private.duganlabs.com has no portfolio page. apps/duganlabs/src/index.js sends every private path that is not the hub to serviceUpstream('UPSTREAM'), the legacy site. The owner cannot see every app in one passkey-gated view.

## Users

The owner persona in apps/duganlabs/pm/product.md: see what is shipping across DuganLabs from private.duganlabs.com/pm.

## Outcome

An owner session at private.duganlabs.com/pm sees every domain app's column counts, the open work, and the epics in pm/EPICS.md. Those facts match the root BOARD.md generated from the same commit.

## Scope

In: private.duganlabs.com/pm and /pm.json on the dl-duganlabs Worker, reading every apps/<app>/pm/pm.generated.js plus pm/EPICS.md.
Out: replacing the other apps' own /pm pages (F4). Out: a D1 mirror. Out: owner writes (F7). Out: the legacy site, which stays on the UPSTREAM binding for paths this page does not handle.

## Acceptance criteria

- [ ] CDO design ACs attached before Ready
- [ ] With no owner session, GET https://private.duganlabs.com/pm and /pm.json return 302 to /login and do not call the legacy upstream.
- [ ] https://duganlabs.com/pm does not return the portfolio. The apex stays the public coming-soon page.
- [ ] With an owner session, the page lists all 11 apps that have apps/<app>/pm/BOARD.md: basenative, boxsized, duganlabs, greenput, hipowerinc, pendingbusiness, t4bs, theduganhouse, visitnorthwood, warrendugan, warrenmd. Each row shows the five column counts. The page also lists every epic in pm/EPICS.md with its status. The counts and epic rows match root BOARD.md from `node tools/pm/sync.mjs` on that commit.
- [ ] /pm.json returns that cross-app model (apps, column counts, epics, briefs), not only the duganlabs app.
- [ ] The duganlabs kanban and duganlabs brief links are on this page, so F4 does not add a second board at the same path.
- [ ] A private path this page does not handle still reaches serviceUpstream('UPSTREAM').
- [ ] The response uses a nonce CSP, cache-control private, no-store, noindex, and no style attributes. With an owner session, Lighthouse 13 Performance, Accessibility, and Best Practices are each at least 95 on mobile and desktop (standards/web-platform.md). SEO does not apply, because the response is noindex.

## Metrics

none

## Links

- BOARD.md
- pm/EPICS.md
- apps/duganlabs/src/index.js
- tools/pm/sync.mjs
- tools/pm/lib.mjs
- standards/web-platform.md
