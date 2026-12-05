# F21 — Shared loader package every app imports for the consent platform (GTM optional)

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E10
- cards: T23
- priority: P1
- size: M
- after: F17, F18, F19
- regulation: GDPR Art. 25 (privacy by design); ePrivacy Art. 5(3)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's scope update)
- prs: 

## Problem

If each app wires the CMP (and, if it opts in, GTM) itself, ordering bugs (tags before consent defaults) and drift between apps are certain. The loader must work fully without GTM.

## Users

Every DuganLabs and GreenPut-hosted app; agents scaffolding new apps.

## Outcome

One import (rendered by `libs/coming-soon` and seeded by `tools/scripts/new-app.mjs`) loads, in order: consent defaults (F18), the CMP (F17), then, only if the app has opted in through config, the GTM snippet for the app's container and environment (F20). CSP is updated to match. With GTM off, the CMP and Consent Mode still load completely.

## Scope

In: loader module, per-app config in content.json (GTM opt-in flag, and only when on: container ID, environment; plus categories override), CSP/nonce handling in the security headers, new-app seeding with GTM off by default, adoption on all domain apps.
Out: Container contents (F19). An app with GTM off must not load a container snippet.

## Acceptance criteria

- [ ] Every domain app loads the CMP only through the loader, and GTM only through the loader when the app has opted in (CI check: no raw GTM snippet anywhere else; apps with GTM off load no GTM snippet).
- [ ] Order is enforced: consent defaults, then CMP, then GTM only if opted in; a test fails on any other order, and a no-GTM app still gets defaults and the CMP.
- [ ] When GTM is on, environment is picked from the deploy target (dev, stg, prd); production never loads a dev container.
- [ ] CSP allows only the needed origins and the nonce (Google origins only when GTM is on); Turnstile and passkey login keep working.
- [ ] new-app seeds the loader config for new domains with GTM off by default. An app turns GTM on through config.

## Metrics

Apps on the loader (target: all domain apps). GTM loaded only on opted-in apps.

## Links

- Epic: pm/EPICS.md
- Depends on: F17, F18, F19, F20; `libs/coming-soon` (render.js, security headers); `tools/scripts/new-app.mjs`; content.json.
