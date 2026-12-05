# F3 — Landing copy is "T4BS. A game. Sign in and play."

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R4
- cards: T5
- decision: Chief, 2026-12-05

## Problem

The t4bs.com landing still pitches the v1 game. `apps/t4bs/content.json` points say "unlimited free play", "Four lives for an entire phrase", and "An all-in shove ends the round one way or the other." The brand-sheet line is already the meta description: "T4BS. A game. Sign in and play."

## Users

Visitor. Player, once they sign in.

## Outcome

The t4bs.com landing uses the brand-sheet copy "T4BS. A game. Sign in and play." and no longer pitches shared lives, unlimited free play, or an all-in shove.

## Scope

In: the t4bs.com landing. Copy comes only from the brand block in `apps/t4bs/content.json`. Layout, header, tokens, favicon, and meta follow the acceptance criteria below.
Out: the game in `apps/t4bs-game`, and per-page OG titles (epic E4).

## Acceptance criteria

- [ ] The t4bs.com landing shows "T4BS. A game. Sign in and play."
- [ ] The landing does not mention shared lives, unlimited free play, or an all-in shove

decision: CDO, 2026-12-05

- [ ] Use the existing BaseNative layout, header (mark, wordmark, Log in) and tokens; no hand-rolled replacements. The brand block in apps/t4bs/content.json is the only copy source; commit the pnpm brand:build output.
- [ ] Hero centered vertically in the viewport; no empty card grid or leftover sections; no horizontal scroll at 375, 768 or 1280px.
- [ ] WCAG AA: one h1 with the product name; sign-in is a real link or button with an accessible name and a visible focus ring; contrast at least 4.5:1 for text and 3:1 for the button outline in both color schemes; html lang set; tab order header, hero, sign-in.
- [ ] Mono favicon switches white/black with prefers-color-scheme; theme-color, og:title and og:description match the new copy; no v1 pitch left in meta.
- [ ] PR includes screenshots at 375 and 1280, light and dark (4 per app).
- [ ] Visible copy is exactly "T4BS. A game. Sign in and play.": h1 "T4BS.", subline "A game.", primary button "Sign in and play" linking to the existing sign-in route, magenta accent kept.
- [ ] Remove the Coming soon pill, the "One subject…" headline, the early-access email form and consent checkbox, and the three feature cards (daily/free play, four lives, all-in shove). Move the privacy link to the footer.
- [ ] grep finds no "shared lives", "unlimited free", "all-in" or "early access" in the app or its content.json.

## Metrics

none

## Links

- Brand description: `apps/t4bs/content.json` (`brand.description`)
- Landing points: `apps/t4bs/content.json` (`points`)
