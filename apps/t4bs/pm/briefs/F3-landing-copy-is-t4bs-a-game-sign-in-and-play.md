# F3 — Landing copy is "T4BS. A game. Sign in and play." and keeps the email signup

- status: proposed
- owner: tpm
- tier: 1
- worker: CAO +1
- roadmap: R4
- epic: E14
- cards: T5
- decision: Chief, 2026-12-05
- source: SEM triage, 2026-12-14 (re-scoped: the Dec 5 plan removed the landing email form, which conflicts with E14)

## Problem

The t4bs.com landing still pitches the v1 game. `apps/t4bs/content.json` points say "unlimited free play", "Four lives for an entire phrase", and "An all-in shove ends the round one way or the other." The brand-sheet line is already the meta description: "T4BS. A game. Sign in and play."

The Dec 5 plan removed the landing email form. E14 (Warren via Chief, 2026-12-14) puts the email signup on every apex: `signup.enabled` is true in content.json and `validateTenant` fails a tenant whose apex lacks a working signup (#181). So the landing keeps the signup and adds a sign-in link.

## Users

Visitor, who can leave an email. Player, once they sign in at private.t4bs.com.

## Outcome

The t4bs.com landing uses the brand-sheet copy "T4BS. A game. Sign in and play." with the standard email signup and a sign-in link, and no longer pitches shared lives, unlimited free play, or an all-in shove.

## Scope

In: the t4bs.com landing. Copy comes only from the brand block in `apps/t4bs/content.json`. Keep the apex email signup (form#lead, Turnstile, consent) as the GreenPut signup vertical renders it. Remove the Coming soon pill, the "One subject…" headline and the three feature cards.
Out: the game in `apps/t4bs-game`, per-page OG titles (epic E4), changes to the signup vertical, any double opt-in change (T31).
UI brief: waits for CDO design ACs before Ready. Moved back to Backlog on 2026-12-14.

## Acceptance criteria

- [ ] The t4bs.com landing shows "T4BS. A game. Sign in and play." and a sign-in link to private.t4bs.com.
- [ ] The landing renders form#lead with an email input, an allowed Turnstile sitekey and the consent text, and a no-JS POST still 303s to /?joined=1. `apex-signup.test.mjs`, `check-content.mjs` and the Signup synthetic stay green; `signup.enabled` stays true.
- [ ] The landing does not mention shared lives, unlimited free play, or an all-in shove; grep finds no "shared lives", "unlimited free" or "all-in" in the app or its content.json.
- [ ] CDO design ACs attached before Ready (see below).

## Design ACs (CDO of 2026-12-05, kept)

decision: CDO, 2026-12-05

- [ ] Use the existing BaseNative layout, header (mark, wordmark, Log in) and tokens; no hand-rolled replacements. The brand block in apps/t4bs/content.json is the only copy source; commit the pnpm brand:build output.
- [ ] Hero centered vertically in the viewport; no empty card grid or leftover sections; no horizontal scroll at 375, 768 or 1280px.
- [ ] WCAG AA: one h1 with the product name; sign-in is a real link or button with an accessible name and a visible focus ring; contrast at least 4.5:1 for text and 3:1 for the button outline in both color schemes; html lang set; tab order header, hero, signup, sign-in.
- [ ] Mono favicon switches white/black with prefers-color-scheme; theme-color, og:title and og:description match the new copy; no v1 pitch left in meta.
- [ ] PR includes screenshots at 375 and 1280, light and dark (4 per app).
- [ ] Move the privacy link to the footer. Magenta accent kept.

## Design ACs superseded on 2026-12-14 (CDO to re-issue with the signup kept)

- Visible copy exactly "T4BS. A game. Sign in and play." with a primary "Sign in and play" button and nothing else.
- Remove the early-access email form and consent checkbox.
- grep finds no "early access" (the signup form's own wording may use it until the CDO sets the copy).

## Metrics

none

## Links

- Brand description: `apps/t4bs/content.json` (`brand.description`)
- Landing points: `apps/t4bs/content.json` (`points`)
- Signup vertical: `libs/greenput/src/signup.js`
