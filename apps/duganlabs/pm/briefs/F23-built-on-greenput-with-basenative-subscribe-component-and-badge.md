# F23 — Built on GreenPut with BaseNative: shared subscribe component and footer badge

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E14
- blocked_on: CDO design acceptance criteria (UI brief, rule of 2026-12-05)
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

One BaseNative subscribe component in `libs/coming-soon` that talks only to the GreenPut email-subscribe flow (greenput F19), plus a "Built on GreenPut with BaseNative" footer badge on every site linking to both products.

## Scope

In: a subscribe component with config (list, source, copy) in content.json, a short notice at collection near the field, the badge in the shared footer with light and dark variants, new-app seeding of both, removal of the old `/api/lead` form path once each app migrates.
Out: per-app migration (rollout cards on this board).

## Acceptance criteria

- [ ] The component posts only to the GreenPut flow over a service binding, and no app posts directly to dl-leads.
- [ ] After submit, the page shows a "Check your inbox" state. Errors and rate limits have accessible messages.
- [ ] The badge renders in the shared footer on every site, links to the GreenPut and BaseNative pages, and can't be turned off per app without an ADR.
- [ ] new-app seeds the component and badge for new domains.
- [ ] Turnstile and the passkey login keep working, and CSP stays tight.
- [ ] Standard Design ACs apply; CDO design ACs attached before Ready.

## Metrics

Sites on the shared component and badge (target: every domain app), and badge click-through to GreenPut and BaseNative (source: GreenPut events).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: greenput F19, F20, F21; `libs/coming-soon` (render.js form, footer, content.js); `tools/scripts/new-app.mjs`; Turnstile; dl-leads.
