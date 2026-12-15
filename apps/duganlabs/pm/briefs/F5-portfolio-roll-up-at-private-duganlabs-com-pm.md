# F5 — Portfolio roll-up at private.duganlabs.com/pm

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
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
Takes over the route that duganlabs T4 ("Serve /pm from the duganlabs Worker") would have served; T4 was dropped on 2026-12-14 and apps/duganlabs/www/src/index.js mounts no second single-app board. Out: replacing the other apps' own /pm pages (F4). Out: a D1 mirror. Out: owner writes (F7). Out: the legacy site, which stays on the UPSTREAM binding for paths this page does not handle.

## Acceptance criteria

- [x] CDO design ACs attached before Ready
- [ ] With no owner session, GET https://private.duganlabs.com/pm and /pm.json return 302 to /login and do not call the legacy upstream.
- [ ] https://duganlabs.com/pm does not return the portfolio. The apex stays the public coming-soon page.
- [ ] With an owner session, the page lists all 11 apps that have apps/<app>/pm/BOARD.md: basenative, boxsized, duganlabs, greenput, hipowerinc, pendingbusiness, t4bs, theduganhouse, visitnorthwood, warrendugan, warrenmd. Each row shows the five column counts. The page also lists every epic in pm/EPICS.md with its status. The counts and epic rows match root BOARD.md from `node tools/pm/sync.mjs` on that commit.
- [ ] /pm.json returns that cross-app model (apps, column counts, epics, briefs), not only the duganlabs app.
- [ ] The duganlabs kanban and duganlabs brief links are on this page, so F4 does not add a second board at the same path.
- [ ] A private path this page does not handle returns the platform 404 and reaches no other Worker (the legacy UPSTREAM forward was retired in T179628, 2026-12-14; it used to reach serviceUpstream('UPSTREAM')).
- [ ] The response uses a nonce CSP, cache-control private, no-store, noindex, and no style attributes. With an owner session, Lighthouse 13 Performance, Accessibility, and Best Practices are each at least 95 on mobile and desktop (standards/web-platform.md). SEO does not apply, because the response is noindex.

decision: CDO, 2026-12-05

The standard design acceptance criteria also apply: brand block and committed brand build, mono favicon, meta and theme-color, WCAG 2.2 AA, contrast from the token hex in light and dark, no horizontal scroll at 375, 768 and 1280, desktop and mobile screenshots in light and dark, BaseNative components and tokens before hand-rolled UI, the same brand shell on private.<domain> as the apex, and no secrets or personal data in copy or screenshots.

- [ ] One row or tile per product (11): mark, counts per column (Backlog, Ready, In Progress, Done) and the highest open priority; clicking opens that app's board (/pm, or /owner/pm on t4bs and pendingbusiness).
- [ ] Counts are real numbers with text labels, not just a bar; any chart has a text equivalent and 3:1 non-text contrast.
- [ ] A board that fails to load shows an inline error on its own tile; never blank the page.
- [ ] Sorted by highest open priority, then by name; last-updated time shown in PT.

## Metrics

none

## Links

- BOARD.md
- pm/EPICS.md
- apps/duganlabs/src/index.js
- tools/pm/sync.mjs
- tools/pm/lib.mjs
- standards/web-platform.md
