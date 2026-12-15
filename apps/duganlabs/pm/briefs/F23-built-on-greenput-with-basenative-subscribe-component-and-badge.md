# F23 — Built on BaseNative, Grown on GreenPut: shared subscribe component and footer badge

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E14
- cards: T25
- priority: P0
- size: M
- after: greenput F19
- regulation: CCPA notice at collection; CAN-SPAM (consent wording)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's direction: email subscribe as the basic GreenPut flow)
- prs: 

## Problem

Every DuganLabs app should prove the stack it sells: GreenPut for lead intake and BaseNative for the UI. Today each coming-soon page posts its own form to `/api/lead`, and nothing on the page says what it's built on.

## Users

Visitors to every DuganLabs domain; prospective GreenPut and BaseNative customers; the owner.

## Outcome

The shared email signup rendered by the GreenPut signup vertical (`libs/greenput` `createTenant`, with the form markup from `libs/basenative`) that talks only to the GreenPut email-subscribe flow (greenput F19), plus a "Built on BaseNative, Grown on GreenPut" footer badge on every site linking to both products.

## Scope

In: a subscribe component with config (list, source, copy) in content.json, a short notice at collection near the field, the badge in the shared footer with light and dark variants, new-app seeding of both, removal of the old `/api/lead` form path once each app migrates.
Out: per-app migration (rollout cards on this board).

## Acceptance criteria

- [ ] The component posts only to the GreenPut flow over a service binding, and no app posts directly to dl-leads.
- [ ] After submit, the page shows a success state. While double opt-in is off (the default until greenput T31), the success copy is "You're on the list". "Check your inbox" appears only when signup.doubleOptIn is on, matching the CDO design ACs on pendingbusiness F3 and t4bs F3. Errors and rate limits have accessible messages.
- [ ] Screenshots at 375 and 1280, in light and dark, are attached to the PR. They stay required.
- [ ] The badge renders in the shared footer on every site, links to the GreenPut and BaseNative pages, and can't be turned off per app without an ADR.
- [ ] new-app seeds the component and badge for new domains.
- [ ] Turnstile and the passkey login keep working, and CSP stays tight.
- [ ] Standard Design ACs apply; CDO design ACs attached before Ready.

## Design acceptance criteria

- [ ] It's one shared BaseNative component used on all 11 apexes, with no per-site forks. The accent, copy and list ID come from the brand block.
- [ ] It implements every F19 state and works with JS off: plain form POST, falling back to a full-page result.
- [ ] It's responsive at 375, 768 and 1280px, and the field and button stack at 375px. Target size is at least 24x24 (WCAG 2.2), and the field and button are at least 44px tall.
- [ ] The badge is a small mono mark plus the text "Built on BaseNative, Grown on GreenPut" in the footer, switches light and dark, and has at least 4.5:1 text contrast. It links to https://greenput.com with a UTM tag naming the source site, and has no layout shift.
- [ ] The badge is not shown on the greenput.com apex.
- [ ] PR screenshots cover all 11 sites at 375 and 1280, in light and dark.

## Metrics

Sites on the shared component and badge (target: every domain app), and badge click-through to GreenPut and BaseNative (source: GreenPut events).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: greenput F19, F20, F21; `libs/greenput` (`createTenant`, `signup.js`, `footer.js`) and `libs/basenative` (`render.js` form and footer); `tools/scripts/new-app.mjs`; Turnstile; dl-leads.
