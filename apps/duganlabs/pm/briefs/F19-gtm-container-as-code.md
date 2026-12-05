# F19 — Google Tag Manager container as code: shared base, per-app overrides, consent-gated tags

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E10
- cards: T21
- priority: P1
- size: L
- after: F17, F18
- regulation: GDPR Art. 5(2) (accountability), Art. 25 (privacy by design)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's scope update: GTM container as code)
- prs: 

## Problem

GTM is optional and opt-in per app. For apps that turn it on, containers edited by hand in the web UI drift, can't be reviewed, and can fire tags without consent. Opted-in apps must stay in sync with the consent platform. Apps that do not opt in have no GTM container and are out of scope for this brief.

## Users

Owner; agents adding tags; reviewers.

## Outcome

For each app that opts in, the GTM container is defined in the repo as versioned JSON (or generated for the GTM API) with one shared base and small per-app overrides, and every non-essential tag is consent-gated.

## Scope

In: `libs/gtm` (proposed) with `base/` (variables, consent triggers, shared tags) and `apps/<app>.json` overrides only for apps that opt in, a generator that merges base and override into a GTM API payload, built-in consent checks (Consent Mode "additional consent" settings per tag), naming conventions, schema validation, and the per-app opt-in config.
Out: Publishing and CI (F20), drift detection (F22). Apps that have not opted in.

## Acceptance criteria

- [ ] One base plus per-app overrides generate a full container per opted-in app and environment, deterministically (same input, same output). Apps that have not opted in are not generated.
- [ ] Every tag declares required consent (analytics_storage, ad_storage, etc.), and the generator fails on a non-essential tag without consent settings.
- [ ] Triggers for non-essential tags fire only after consent (consent-initialized and consent-update events from F18).
- [ ] No secrets, IDs of people, or personal data in container files; container and measurement IDs are config, not secrets.
- [ ] The README documents how to add a tag in one PR.

## Metrics

Tags without consent settings on opted-in apps (target 0); opted-in apps generated from the base (target: all opted-in apps).

## Links

- Epic: pm/EPICS.md
- Depends on: F17, F18, F20, F21.
