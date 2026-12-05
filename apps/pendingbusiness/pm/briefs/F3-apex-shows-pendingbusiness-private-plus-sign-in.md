# F3 — Apex shows "PendingBusiness. Private." plus sign-in

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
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

In: the public pendingbusiness.com page. Remove the invitation lead form and show the brand line plus sign-in. Layout, header, tokens, favicon, and meta follow the acceptance criteria below.
Out: the private app at private.pendingbusiness.com (`apps/pendingbusiness-app`).

## Acceptance criteria

- [ ] pendingbusiness.com does not render the invitation lead form (cta "Request an invitation")
- [ ] The apex shows "PendingBusiness. Private." and a sign-in

decision: CDO, 2026-12-05

- [ ] Use the existing BaseNative layout, header (mark, wordmark, Log in) and tokens; no hand-rolled replacements. The brand block in apps/pendingbusiness/content.json is the only copy source; commit the pnpm brand:build output.
- [ ] Hero centered vertically in the viewport; no empty card grid or leftover sections; no horizontal scroll at 375, 768 or 1280px.
- [ ] WCAG AA: one h1 with the product name; sign-in is a real link or button with an accessible name and a visible focus ring; contrast at least 4.5:1 for text and 3:1 for the button outline in both color schemes; html lang set; tab order header, hero, sign-in.
- [ ] Mono favicon switches white/black with prefers-color-scheme; theme-color, og:title and og:description match the new copy; no v1 pitch left in meta.
- [ ] PR includes screenshots at 375 and 1280, light and dark (4 per app).
- [ ] Visible copy is exactly "PendingBusiness. Private." plus sign-in: h1 "PendingBusiness.", subline "Private.", primary sign-in button; keep the header Log in or merge it, but never show two equal-weight sign-ins in the hero.
- [ ] Remove the Private beta pill, the treasury headline and subcopy, the Request an invitation form and consent checkbox, the feature mock card and the cards below it. No client-side calls to the invitation endpoint; delete the form markup, don't hide it.
- [ ] Keep the slate dark palette; no mention of features, yield or members anywhere, including meta and OG.

## Metrics

none

## Links

- `apps/pendingbusiness/content.json`
- Lead form: `libs/coming-soon/src/render.js` (`signupForm`; `form: false` omits it)
- Sign-in: footer "Log in" and `/login` in `libs/coming-soon/src/render.js`
