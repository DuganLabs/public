# F17 — Shared consent management platform package

- status: proposed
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

Every DuganLabs domain renders from `libs/coming-soon`, but there is no consent management platform (CMP). Without one shared CMP, each app would handle cookies, tags and opt-outs differently. The consent platform does not depend on Google Tag Manager and must work fully without it.

## Users

Visitors to every DuganLabs and GreenPut-hosted site; the owner; agents adding tags.

## Outcome

A BaseNative package (proposed name `libs/consent`) that renders the banner and preferences layer, keeps consent state, applies region-aware defaults, honors GPC, emits Consent Mode v2 updates (duganlabs F18), and writes every decision to the GreenPut consent ledger (greenput F7) through a service binding. It works with or without GTM.

## Scope

In: banner and preferences UI on BaseNative, consent categories config with per-app overrides, a first-party consent cookie holding no personal data, an `onConsentChange` API, ledger writes, server-side region detection from Cloudflare's request country, a GPC check on request and in the browser, a versioned banner text.
Out: GTM container contents (F19), which are optional and opt-in per app. App adoption (F21, greenput F13).

## Acceptance criteria

- [ ] The package exports one entry point that `libs/coming-soon` renders on every site; apps set categories and copy only through config.
- [ ] Categories default to necessary only. No pre-ticked boxes, and Reject is as prominent as Accept.
- [ ] Region defaults come from a reviewed table in the repo (opt-in regions denied by default, opt-out regions per the lawyer); the region is decided on the server and never stored with personal data.
- [ ] GPC is honored before any script runs and recorded as an opt-out.
- [ ] Each decision writes to the ledger with the banner version, region, GPC flag and categories. The local cookie holds only the consent state and version.
- [ ] Consent can be reopened from a footer link on every page.
- [ ] Works without JavaScript for the "necessary only" state (no tags load).
- [ ] The CMP and Consent Mode defaults work fully when the app has not opted into GTM: no GTM snippet is loaded, and no behavior requires a GTM container.
- [ ] Standard Design ACs apply; CDO design ACs attached before Ready.

## Metrics

Sites on the shared CMP (target: every domain app); consent rate by region.

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: greenput F7 (ledger), `libs/coming-soon` (render.js, security headers/CSP), Turnstile (must keep working under necessary-only).
