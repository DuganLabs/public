# F4 — Serve /pm on the other 10 domain apps

- status: review
- owner: tpm
- tier: 3
- worker: CAO +1
- roadmap: R3
- epic: E5
- cards: T6
- prs: 
- source: SEM request, 2026-12-05

## Problem

private.basenative.com/pm is the only board on a Worker. `pmUpstream` is imported only from apps/basenative/src/index.js. The other 10 domain apps already have apps/<app>/pm files, and each has a Ready card to wire the board, but none of them serve it.

## Users

The owner persona on each app's product.md, deciding what is next. TPM and SEM agents, reading /pm.json.

## Outcome

Each of the 10 apps serves its own board behind the passkey login. Where the product already owns the private host, the board is under the shared /owner hub.

## Scope

In: boxsized, duganlabs, greenput, hipowerinc, pendingbusiness, t4bs, theduganhouse, visitnorthwood, warrendugan, warrenmd.
Out: duganlabs T4 (dropped 2026-12-14, superseded by F5/T7). Out: basenative, which already serves /pm. Out: the cross-app layout of private.duganlabs.com/pm (F5). Out: editing the board from the page (F7). Out: moving the existing per-app E1 "Serve /pm" cards; they stay where they are.

## Acceptance criteria

- [x] CDO design ACs attached before Ready
- [ ] boxsized, hipowerinc, theduganhouse, visitnorthwood, and warrenmd (createSite only today) serve GET private.<domain>/pm, /pm.json, and /pm/briefs/<F#> with the contract in libs/pm/test/handler.test.mjs: no owner session returns 302 to /login and makes no upstream fetch; an owner session returns 200; the apex host does not return 200 for those paths. The apex coming-soon page and the private hub at /, /leads, and /login still respond as they do now.
- [ ] greenput and warrendugan keep the createPrivateGate they already have. /pm, /pm.json, and /pm/briefs/<F#> are answered by pmUpstream placed ahead of serviceUpstream('UPSTREAM'). Every other private path still reaches that upstream.
- [ ] duganlabs does not mount a second single-app board at private.duganlabs.com/pm. That URL is the portfolio in F5, and the portfolio includes the duganlabs kanban and links to duganlabs briefs. Every private path the portfolio does not handle still reaches serviceUpstream('UPSTREAM').
- [ ] t4bs and pendingbusiness serve the board at private.<domain>/owner/pm, /owner/pm.json, and /owner/pm/briefs/<F#>, using pmUpstream's base. GET /owner/pm with no session returns 302 to /owner/login. The product at private.<domain>/ is unchanged. The apex does not serve the board: /owner on the apex 301s to https://private.<domain>/owner, which is the ownerMount '/owner' hub (CHI-29; routes private.t4bs.com/owner and private.t4bs.com/owner/* on dl-t4bs, and the same pair on dl-pendingbusiness).
- [ ] Each owner hub links to that app's board the way apps/basenative/src/index.js links /pm as "Product & project". On t4bs and pendingbusiness the href is /owner/pm.
- [ ] The HTML is the coming-soon layout: a nonce CSP, cache-control private, no-store, noindex, and no style attributes. An owner session sees the seven columns, with TPM on Backlog, Ready and Dropped and SEM on In Progress, Blocked, Review and Done.

decision: CDO, 2026-12-05

The standard design acceptance criteria also apply: brand block and committed brand build, mono favicon, meta and theme-color, WCAG 2.2 AA, contrast from the token hex in light and dark, no horizontal scroll at 375, 768 and 1280, desktop and mobile screenshots in light and dark, BaseNative components and tokens before hand-rolled UI, the same brand shell on private.<domain> as the apex, and no secrets or personal data in copy or screenshots.

- [x] Built from one shared /pm view (BaseNative components and tokens), with per-domain branding only from content.json; no forked copies per app.
- [ ] Behind owner sign-in; signed-out users are sent to sign-in with a return path; never indexed (noindex plus robots).
- [x] Board columns and card anatomy match the duganlabs /pm exactly (title, epic, priority chip, owner, status); the priority chip uses text plus color, never color alone.
- [x] Empty state for an app with no cards: one sentence and a link to the portfolio roll-up.
- [ ] Columns stack at 375px; no horizontal scroll at 375 or 768px.

## Metrics

none

## Links

- libs/pm/src/handler.js
- libs/pm/test/handler.test.mjs
- apps/basenative/src/index.js
- apps/t4bs/src/index.js
- apps/pendingbusiness/src/index.js
- libs/coming-soon/src/gate.js
- docs/agentic/pm.md
