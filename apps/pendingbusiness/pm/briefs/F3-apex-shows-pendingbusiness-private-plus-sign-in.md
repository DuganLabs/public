# F3 — Apex shows "PendingBusiness. Private.", keeps the email signup and links sign-in

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +1
- roadmap: R4
- epic: E14
- cards: T5
- decision: Chief, 2026-12-05
- source: SEM triage, 2026-12-14 (re-scoped: the Dec 5 plan removed the apex form, which conflicts with E14); CDO design ACs and hero copy decision, 2026-12-14

## Problem

pendingbusiness.com still leads with "Request an invitation": `apps/pendingbusiness/content.json` sets `cta` to "Request an invitation" on the shared lead form, with a Private beta pill, a treasury headline and feature cards. The brand description is already "PendingBusiness. Private."

The Dec 5 plan (Chief) removed the lead form from the apex. E14 (Warren via Chief, 2026-12-14) puts the email signup on every apex: `content.json` has `signup.enabled: true` and `validateTenant` fails any tenant whose apex lacks a working signup (#181). The two cannot both hold, so the apex keeps the signup and adds a sign-in link.

Today the signup button label comes from the top-level `cta` in content.json (`libs/basenative/src/render.js`: `c.cta` or "Request access" / "Get early access"), so a per-tenant label of "Notify me" needs one small shared change.

## Users

Visitor, who can leave an email. Owner, who signs in at private.pendingbusiness.com.

## Outcome

The apex shows "PendingBusiness. Private." with the email signup as the primary action (button "Notify me") and a secondary "Sign in" link to https://private.pendingbusiness.com/, and nothing about features, yield or members.

## Scope

In: the public pendingbusiness.com page. Keep the apex email signup (form#lead, Turnstile, consent) as the GreenPut signup vertical renders it. Add the sign-in link to https://private.pendingbusiness.com/. Remove the beta pill, the treasury headline and subcopy, the mock card and the cards below it. Hero copy as decided by the CDO (see Design ACs).
In, shared and small (decision 2026-12-14): an optional per-tenant `signup.cta` in content.json, read by the signup vertical, that sets the apex signup button label. Tenants without it keep today's label (top-level `cta`, then the defaults). The same change serves t4bs F3; whichever card lands first adds it.
Out: the private app at private.pendingbusiness.com (`apps/pendingbusiness-app`); other changes to the signup vertical; any double opt-in change (T31).
UI brief: CDO design ACs attached 2026-12-14; moved to Ready.

## Acceptance criteria

- [ ] pendingbusiness.com renders form#lead with an email input, an allowed Turnstile sitekey and the consent text, and a no-JS POST still 303s to /?joined=1. `libs/greenput/test/apex-signup.test.mjs`, `tools/scripts/check-content.mjs` and the Signup synthetic stay green; `signup.enabled` stays true.
- [ ] The hero shows h1 "PendingBusiness.", subline "Private.", the signup button "Notify me", and a "Sign in" link to https://private.pendingbusiness.com/ below the form, with the signup as the primary action.
- [ ] The apex does not show the "Request an invitation" cta, the Private beta pill, the treasury headline, the feature mock card or the cards below it.
- [ ] `signup.cta`: with `"signup": { ..., "cta": "Notify me" }` the apex button reads "Notify me"; a tenant without `signup.cta` renders exactly the label it renders today (parity snapshot unchanged for the other apexes); an invalid value (empty, not a string, or over the existing 28-character cta limit) fails `validateTenant` or is rejected by the same rule as `cta`; tests cover the set and unset cases.
- [ ] CDO design ACs (below) are met.

## Design ACs (UI briefs)

CDO design ACs, 2026-12-14. They replace the Dec 5 lists.

HERO COPY DECISION. The signup is the primary action and the sign-in link is secondary. Both sites use the same button label because they share one component.
- pendingbusiness: h1 "PendingBusiness." / subline "Private." / button "Notify me" / link "Sign in" → https://private.pendingbusiness.com/
- t4bs: h1 "T4BS." / subline "A game." / button "Notify me" / link "Sign in and play" → https://private.t4bs.com/

- [ ] Standard ACs 1–10 apply (baseline section 6, same as template "Design ACs (UI briefs)").
- [ ] The hero copy is exactly the decision above, sourced from the brand block in apps/pendingbusiness/content.json. The h1 and subline read "PendingBusiness. Private."
- [ ] The page uses one shared BaseNative layout. The hero's DOM order is: h1, subline, shared GreenPut signup (form#lead, duganlabs F23), then the sign-in link. There is no per-site form markup or fork.
- [ ] The submit button is the only filled button in the hero. "Sign in" is a text link below the form, with an underline or another cue that isn't color, and its accessible name is "Sign in".
- [ ] The apex has one sign-in entry: the header "Log in" is removed and the footer "Log in" stays.
- [ ] "Request an invitation", "Request access" and "Get early access" appear nowhere on the page, including meta and OG.
- [ ] The Private beta pill, treasury headline and subcopy, mock card and the cards below it are removed from the markup, not just hidden with CSS. No empty sections remain, and the hero is centered vertically.
- [ ] Every greenput F19 state is kept: idle, "Subscribing…", success, invalid, rate-limited and server error. New, already-subscribed and suppressed addresses get an identical message with the same timing and layout.
- [ ] Errors show inline under the field and use aria-describedby and aria-live. The field keeps its value after an error.
- [ ] The bot check is invisible (Turnstile managed, or a honeypot as fallback), with no challenge UI.
- [ ] With no JS, the form POSTs to /api/lead and gets a 303 to /?joined=1 or /?error=…#lead, showing the same messages as the JS version.
- [ ] The consent checkbox is unchecked by default and its label is the current GreenPut v2 consent statement, unchanged (`CONSENT_VERSION` 'v2', rendered by `consentStatement` in `libs/greenput/src/consent.js`), with the privacy link next to it. No per-site rewording; Warren's Dec 14 v2 wording stays on all 11 sites (Chief, 2026-12-16). This replaces the CDO's proposed "Email me about PendingBusiness. No spam; unsubscribe anytime."
- [ ] The "Check your inbox" copy shows only when signup.doubleOptIn is on, which waits on T31. Until then the success state reads "You're on the list".
- [ ] Tab order is: skip link, brand, email, button, consent, privacy, Sign in, footer. Every :focus-visible ring is at least 3:1, and Enter submits.
- [ ] The email field has a programmatic label, type=email and autocomplete=email. The field and button are at least 44px tall.
- [ ] Text contrast is at least 4.5:1, and the border, focus ring and underline are at least 3:1, in light and dark. Keep the slate #475569 palette and use BaseNative primary button tokens.
- [ ] Status announcements don't move focus unexpectedly.
- [ ] prefers-reduced-motion turns off transitions.
- [ ] At 375px the field and button stack. There is no horizontal scroll at 375, 768 or 1280.
- [ ] The meta description is byte-equal to "PendingBusiness. Private.", and OG has no invitation, treasury, yield or member copy.
- [ ] The PR lists screenshots at 375 and 1280, in light and dark, for idle, success and one error.

### CDO sign-off additions (2026-12-16)

- [ ] "Sign in" is a real `<a href="https://private.pendingbusiness.com/">`, not a button or role=button; it works with Enter and with no JS.
- [ ] The link target is at least 24x24 CSS px, aiming for 44 px tall.
- [ ] The h1 plus subline equal brand.description "PendingBusiness. Private." in apps/pendingbusiness/www/content.json; the CTA and link labels come from the E14 decision.
- [ ] Non-blocking: if T38/F31 changes the shared busy label, this brief follows T38 rather than "Subscribing…".

Source: CDO F3 sign-off, /workspace/design-audit/f3-signoff-greenput-f6-acs.md (2026-12-16).

## Metrics

none

## Links

- `apps/pendingbusiness/content.json`
- Signup vertical: `libs/greenput/src/signup.js`; button label today: `libs/basenative/src/render.js` (`signupForm`); onboarding doc docs/greenput/onboarding-micro-site.md
- Sign-in: footer "Log in" and `/login` in `libs/basenative/src/render.js`
- t4bs F3 (same hero decision and same `signup.cta` change)
