# F3 — T4BS landing keeps the email signup as the primary action, with a "Sign in and play" link

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +1
- roadmap: R4
- epic: E14
- cards: T5
- decision: Chief, 2026-12-05
- source: SEM triage, 2026-12-14 (re-scoped: the Dec 5 plan removed the landing email form, which conflicts with E14); CDO design ACs and hero copy decision, 2026-12-14

## Problem

The t4bs.com landing still pitches the v1 game. `apps/t4bs/content.json` points say "unlimited free play", "Four lives for an entire phrase", and "An all-in shove ends the round one way or the other." The brand-sheet line is the meta description: "T4BS. A game. Sign in and play."

The Dec 5 plan removed the landing email form. E14 (Warren via Chief, 2026-12-14) puts the email signup on every apex: `signup.enabled` is true in content.json and `validateTenant` fails a tenant whose apex lacks a working signup (#181). So the landing keeps the signup as the primary action and adds "Sign in and play" as a secondary link.

Today the signup button label comes from the top-level `cta` in content.json (`libs/basenative/src/render.js`: `c.cta` or "Request access" / "Get early access"); t4bs sets no `cta`, so it shows "Get early access".

## Users

Visitor, who can leave an email. Player, once they sign in at private.t4bs.com.

## Outcome

The t4bs.com landing shows h1 "T4BS." and subline "A game." with the email signup as the primary action (button "Notify me") and "Sign in and play" as a secondary link to https://private.t4bs.com/. It no longer pitches shared lives, unlimited free play, or an all-in shove.

## Scope

In: the t4bs.com landing. Copy comes only from the brand block in `apps/t4bs/content.json`. Keep the apex email signup (form#lead, Turnstile, consent) as the GreenPut signup vertical renders it. Remove the Coming soon pill, the "One subject…" headline and the three feature cards. Hero copy as decided by the CDO (see Design ACs).
In, shared and small (decision 2026-12-14): an optional per-tenant `signup.cta` in content.json, read by the signup vertical, that sets the apex signup button label. Tenants without it keep today's label (top-level `cta`, then the defaults). The same change serves pendingbusiness F3; whichever card lands first adds it.
Out: the game in `apps/t4bs-game`, per-page OG titles (epic E4), other changes to the signup vertical, any double opt-in change (T31).
UI brief: CDO design ACs attached 2026-12-14; moved to Ready.

## Acceptance criteria

- [ ] The t4bs.com landing shows h1 "T4BS.", subline "A game.", the signup button "Notify me" as the primary action, and a secondary "Sign in and play" link to https://private.t4bs.com/.
- [ ] The landing renders form#lead with an email input, an allowed Turnstile sitekey and the consent text, and a no-JS POST still 303s to /?joined=1. `apex-signup.test.mjs`, `check-content.mjs` and the Signup synthetic stay green; `signup.enabled` stays true.
- [ ] The landing does not mention shared lives, unlimited free play, or an all-in shove; grep finds no "shared lives", "unlimited free" or "all-in" in the app or its content.json.
- [ ] `signup.cta`: with `"signup": { ..., "cta": "Notify me" }` the apex button reads "Notify me"; a tenant without `signup.cta` renders exactly the label it renders today (parity snapshot unchanged for the other apexes); an invalid value (empty, not a string, or over the existing 28-character cta limit) fails `validateTenant` or is rejected by the same rule as `cta`; tests cover the set and unset cases. If pendingbusiness T5 already landed this change, this card only sets `signup.cta` in apps/t4bs/content.json.
- [ ] CDO design ACs (below) are met.

## Design ACs (UI briefs)

CDO design ACs, 2026-12-14. They replace the Dec 5 lists. The CDO wrote this list as "the pendingbusiness list applies, with these changes"; the changes are applied below and the pendingbusiness items are kept otherwise.

HERO COPY DECISION. The signup is the primary action and the sign-in link is secondary. Both sites use the same button label because they share one component.
- pendingbusiness: h1 "PendingBusiness." / subline "Private." / button "Notify me" / link "Sign in" → https://private.pendingbusiness.com/
- t4bs: h1 "T4BS." / subline "A game." / button "Notify me" / link "Sign in and play" → https://private.t4bs.com/

- [ ] Standard ACs 1–10 apply (baseline section 6, same as template "Design ACs (UI briefs)").
- [ ] The copy is h1 "T4BS." / subline "A game." / button "Notify me" / link "Sign in and play" → https://private.t4bs.com/ (accessible name "Sign in and play").
- [ ] The page uses one shared BaseNative layout. The hero's DOM order is: h1, subline, shared GreenPut signup (form#lead, duganlabs F23), then the sign-in link. There is no per-site form markup or fork.
- [ ] The submit button is the only filled button in the hero. "Sign in and play" is a text link below the form, with an underline or another cue that isn't color, and its accessible name is "Sign in and play".
- [ ] The apex has one sign-in entry: the header "Log in" is removed and the footer "Log in" stays.
- [ ] "Get early access" and "early access" appear nowhere, including meta and OG.
- [ ] The Coming soon pill, the "One subject…" headline and the three feature cards are removed from the markup. A grep for "shared lives", "unlimited free" and "all-in" finds nothing in the app or content.json.
- [ ] Every greenput F19 state is kept: idle, "Subscribing…", success, invalid, rate-limited and server error. New, already-subscribed and suppressed addresses get an identical message with the same timing and layout.
- [ ] Errors show inline under the field and use aria-describedby and aria-live. The field keeps its value after an error.
- [ ] The bot check is invisible (Turnstile managed, or a honeypot as fallback), with no challenge UI.
- [ ] With no JS, the form POSTs to /api/lead and gets a 303 to /?joined=1 or /?error=…#lead, showing the same messages as the JS version.
- [ ] The consent checkbox is unchecked by default and its label is the current GreenPut v2 consent statement, unchanged (`CONSENT_VERSION` 'v2', rendered by `consentStatement` in `libs/greenput/src/consent.js`), with the privacy link next to it. No per-site rewording; Warren's Dec 14 v2 wording stays on all 11 sites (Chief, 2026-12-16). This replaces the CDO's proposed "Email me about T4BS. No spam; unsubscribe anytime."
- [ ] The "Check your inbox" copy shows only when signup.doubleOptIn is on, which waits on T31. Until then the success state reads "You're on the list".
- [ ] Tab order is: skip link, brand, email, button, consent, privacy, Sign in and play, footer. Every :focus-visible ring is at least 3:1, and Enter submits.
- [ ] The email field has a programmatic label, type=email and autocomplete=email. The field and button are at least 44px tall.
- [ ] The magenta #c4168a accent is kept, and the magenta button fill or outline is at least 3:1 against the page in light and dark.
- [ ] Status announcements don't move focus unexpectedly.
- [ ] prefers-reduced-motion turns off transitions.
- [ ] At 375px the field and button stack. There is no horizontal scroll at 375, 768 or 1280.
- [ ] The meta description is byte-equal to "T4BS. A game. Sign in and play.", and OG has no v1 pitch.
- [ ] Screenshots are of t4bs.com in the same matrix.

### CDO sign-off additions (2026-12-16)

- [ ] "Sign in and play" is a real `<a href="https://private.t4bs.com/">`; it works with Enter and with no JS.
- [ ] The link target is at least 24x24 CSS px, aiming for 44 px tall.
- [ ] In light and dark, text is at least 4.5:1, and the link text, underline and focus ring at least 3:1 (not only the fill).
- [ ] Non-blocking: if T38/F31 changes the shared busy label, this brief follows T38 rather than "Subscribing…".

Source: CDO F3 sign-off, /workspace/design-audit/f3-signoff-greenput-f6-acs.md (2026-12-16).

## Metrics

none

## Links

- Brand description: `apps/t4bs/content.json` (`brand.description`)
- Landing points: `apps/t4bs/content.json` (`points`)
- Signup vertical: `libs/greenput/src/signup.js`; button label today: `libs/basenative/src/render.js` (`signupForm`)
- pendingbusiness F3 (same hero decision and same `signup.cta` change)
