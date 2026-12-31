# F17 — Shared consent management platform package

- status: in_progress
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E8
- cards: T19
- priority: P0
- size: L
- after: greenput F7
- regulation: GDPR Art. 7, ePrivacy Art. 5(3); CCPA 1798.135, 11 CCR 7025
- lawyer_review: yes (default banner copy and category definitions)
- source: Chief, 2026-12-05 (the owner's scope update: cookie consent management is the core)
- prs: 

## Problem

Every DuganLabs domain is a GreenPut tenant rendered through `createTenant` (`libs/greenput`, on `libs/basenative`; `libs/coming-soon` is only a compatibility shim until P6), but there is no consent management platform (CMP). Without one shared CMP, each app would handle cookies, tags and opt-outs differently. The consent platform does not depend on Google Tag Manager and must work fully without it.

## Users

Visitors to every DuganLabs and GreenPut-hosted site; the owner; agents adding tags.

## Outcome

A shared component in `libs/greenput`, built from BaseNative components and tokens (the CDO design ACs name `libs/greenput` as its home), that renders the banner and preferences layer, keeps consent state, applies region-aware defaults, honors GPC, emits Consent Mode v2 updates (duganlabs F18), and writes every decision to the GreenPut consent ledger (greenput F7) through a service binding. It works with or without GTM.

## Scope

In: banner and preferences UI on BaseNative, consent categories config with per-app overrides, a first-party consent cookie holding no personal data, an `onConsentChange` API, ledger writes, server-side region detection from Cloudflare's request country, a GPC check on request and in the browser, a versioned banner text.
Out: GTM container contents (F19), which are optional and opt-in per app. App adoption (F21, greenput F13).

## Acceptance criteria

- [ ] The component has one entry point that `createTenant` renders on every site; apps set categories and copy only through config.
- [ ] Categories default to necessary only. No pre-ticked boxes, and Reject is as prominent as Accept.
- [ ] Region defaults come from a reviewed table in the repo (opt-in regions denied by default, opt-out regions per the lawyer); the region is decided on the server and never stored with personal data.
- [ ] GPC is honored before any script runs and recorded as an opt-out.
- [ ] Each decision writes to the ledger with the banner version, region, GPC flag and categories. The local cookie holds only the consent state and version.
- [ ] Consent can be reopened from a footer link on every page.
- [ ] Works without JavaScript for the "necessary only" state (no tags load).
- [ ] The CMP and Consent Mode defaults work fully when the app has not opted into GTM: no GTM snippet is loaded, and no behavior requires a GTM container.
- [ ] Standard Design ACs apply; CDO design ACs attached before Ready.
- [ ] The Cloudflare Web Analytics beacon on the 8 sites that carry an `analyticsToken` (basenative, duganlabs, hipowerinc, pendingbusiness, t4bs, visitnorthwood, warrendugan, warrenmd) is cookieless and is not gated by consent: duganlabs T63 (brief F35) confirmed with cited Cloudflare sources that the beacon sets and reads no cookie or other device storage and recorded that the consent requirement does not apply to it (Route B; see `docs/privacy/cloudflare-web-analytics.md`). It never loads on `/confirm/*` or `/unsubscribe/*`. Today `libs/basenative/src/site.js` adds it to public apex pages of any site with an `analyticsToken`, with no consent check.

## Design ACs (UI briefs)

CDO design ACs, 2026-12-14.

- [ ] Standard ACs 1–10 apply.
- [ ] There is one shared banner and preferences component in libs/greenput, built from BaseNative components and tokens, with no forks. Only categories and copy change per site, through config.
- [ ] The first layer has "Accept all" and "Reject all" side by side, matching in size, fill, border, weight and contrast, plus "Customize" styled as text. Closing it any other way counts as a reject.
- [ ] No dark patterns: no pre-ticked boxes, no greyed-out Reject, no Reject only under Customize, no countdowns, and no re-prompting after a reject.
- [ ] The first layer names each category in plain language, gives its purpose and links to /privacy. The default copy is marked for lawyer review.
- [ ] The preferences layer has toggles for necessary, analytics, advertising and personalization. Necessary is on, disabled and labeled "Always on", and the rest start off. It has "Save choices", "Accept all" and "Reject all", with Accept and Reject equally prominent, and a close control with an accessible name.
- [ ] The banner isn't modal: no focus trap, no blocking or dimming, and it never covers the signup form at 375px. Focus doesn't move into it on load. It's reachable in DOM order and works with Tab, Shift+Tab, Enter and Space.
- [ ] If the preferences layer is a modal, focus moves in and is trapped. Escape closes it without saving, and focus returns to the control that opened it. Escape never records an accept.
- [ ] Every control has a :focus-visible ring of at least 3:1, is at least 24x24 (44 is the target), and isn't obscured by the banner (WCAG 2.2 Focus Not Obscured).
- [ ] Text contrast is at least 4.5:1 and borders and rings at least 3:1, in light and dark, per site tokens (brand.primary in apps/<d>/content.json). It follows prefers-color-scheme with no flash of the wrong scheme.
- [ ] prefers-reduced-motion removes open and close animation. Saving is announced through aria-live polite with "Cookie preferences saved".
- [ ] Nothing non-essential loads before a choice or after a reject. That includes any Google tag. The Cloudflare Web Analytics beacon, which 8 sites load today, is exempt: duganlabs T63 (brief F35) confirmed it is cookieless (Route B; see `docs/privacy/cloudflare-web-analytics.md`).
- [ ] With GPC set (Sec-GPC: 1 or navigator.globalPrivacyControl), advertising and personalization stay off, the banner shows "Opt-out preference signal honored", and it doesn't ask again about what GPC declined.
- [ ] Persistence uses a first-party cookie holding only the consent state and banner version. A version bump asks again.
- [ ] Every page has a "Cookie settings" footer link that reopens the layer with the current state and works by keyboard.
- [ ] With no JS, the footer link opens a server-rendered preferences page that saves by form POST. The default is necessary-only and no tags load.
- [ ] The component renders on all 11 apexes with each site's brand.
- [ ] Screenshot QA covers the first layer, the preferences layer and the GPC state on all 11 apexes, at 375 and 1280, in light and dark, with no horizontal scroll at 375, 768 or 1280. Paths are listed in the PR.

TPM note (2026-12-14): the beacon line above is applied as written unless duganlabs T63 (brief F35) confirms with cited sources that the beacon is cookieless and records that the consent requirement does not apply to it. T63 confirmed this (Route B, 2026-12-17), so the beacon is not gated. See the acceptance criterion on the beacon above.

## Metrics

Sites on the shared CMP (target: every domain app); consent rate by region.

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: greenput F7 (ledger), `libs/greenput` (`createTenant`, `libs/greenput/src/tenant.js`) and `libs/basenative` (`render.js`, `headers.js` security headers/CSP), Turnstile (must keep working under necessary-only).
