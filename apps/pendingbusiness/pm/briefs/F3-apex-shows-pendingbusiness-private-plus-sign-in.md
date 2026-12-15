# F3 — Apex shows "PendingBusiness. Private.", keeps the email signup and links sign-in

- status: proposed
- owner: tpm
- tier: 1
- worker: CAO +1
- roadmap: R4
- epic: E14
- cards: T5
- decision: Chief, 2026-12-05
- source: SEM triage, 2026-12-14 (re-scoped: the Dec 5 plan removed the apex form, which conflicts with E14)

## Problem

pendingbusiness.com still leads with "Request an invitation": `apps/pendingbusiness/content.json` sets `cta` to "Request an invitation" on the shared lead form, with a Private beta pill, a treasury headline and feature cards. The brand description is already "PendingBusiness. Private."

The Dec 5 plan (Chief) removed the lead form from the apex. E14 (Warren via Chief, 2026-12-14) puts the email signup on every apex: `content.json` has `signup.enabled: true` and `validateTenant` fails any tenant whose apex lacks a working signup (#181). The two cannot both hold, so the apex keeps the signup and adds a sign-in link.

## Users

Visitor, who can leave an email. Owner, who signs in at private.pendingbusiness.com.

## Outcome

The apex shows "PendingBusiness. Private." with the standard email signup and a sign-in link to private.pendingbusiness.com, and nothing about features, yield or members.

## Scope

In: the public pendingbusiness.com page. Keep the apex email signup (form#lead, Turnstile, consent) as the GreenPut signup vertical renders it. Add a sign-in link to private.pendingbusiness.com. Remove the beta pill, the treasury headline and subcopy, the mock card and the cards below it. The signup's own label and button copy come from the vertical (not the "Request an invitation" cta); the CDO decides the final hero copy.
Out: the private app at private.pendingbusiness.com (`apps/pendingbusiness-app`); changing the signup vertical itself (libs/greenput); any double opt-in change (T31).
UI brief: waits for CDO design ACs before Ready. Moved back to Backlog on 2026-12-14.

## Acceptance criteria

- [ ] pendingbusiness.com renders form#lead with an email input, an allowed Turnstile sitekey and the consent text, and a no-JS POST still 303s to /?joined=1. `libs/greenput/test/apex-signup.test.mjs`, `tools/scripts/check-content.mjs` and the Signup synthetic stay green; `signup.enabled` stays true.
- [ ] The apex has a sign-in link to private.pendingbusiness.com (the existing sign-in route), and does not show two equal-weight sign-ins.
- [ ] The apex does not show the "Request an invitation" cta, the Private beta pill, the treasury headline, the feature mock card or the cards below it.
- [ ] CDO design ACs attached before Ready (see below).

## Design ACs (CDO of 2026-12-05, kept)

decision: CDO, 2026-12-05

- [ ] Use the existing BaseNative layout, header (mark, wordmark, Log in) and tokens; no hand-rolled replacements. The brand block in apps/pendingbusiness/content.json is the only copy source; commit the pnpm brand:build output.
- [ ] Hero centered vertically in the viewport; no empty card grid or leftover sections; no horizontal scroll at 375, 768 or 1280px.
- [ ] WCAG AA: one h1 with the product name; sign-in is a real link or button with an accessible name and a visible focus ring; contrast at least 4.5:1 for text and 3:1 for the button outline in both color schemes; html lang set; tab order header, hero, signup, sign-in.
- [ ] Mono favicon switches white/black with prefers-color-scheme; theme-color, og:title and og:description match the new copy; no v1 pitch left in meta.
- [ ] PR includes screenshots at 375 and 1280, light and dark (4 per app).
- [ ] Keep the slate dark palette; no mention of features, yield or members anywhere, including meta and OG.

## Design ACs superseded on 2026-12-14 (CDO to re-issue with the signup kept)

- Visible copy exactly "PendingBusiness. Private." plus sign-in only, with h1 "PendingBusiness.", subline "Private." and one primary sign-in button.
- Remove the Request an invitation form and consent checkbox, and "delete the form markup, don't hide it" (now: the form stays).
- No client-side calls to the invitation endpoint (now: the signup posts to /api/lead as the vertical does).

## Metrics

none

## Links

- `apps/pendingbusiness/content.json`
- Signup vertical: `libs/greenput/src/signup.js`; onboarding doc docs/greenput/onboarding-micro-site.md
- Sign-in: footer "Log in" and `/login` in `libs/basenative/src/render.js`
