# F30 — Enable bounce and complaint intake: MAIL_EVENTS_SECRET in Doppler

- status: accepted
- owner: tpm
- tier: 0
- worker: CTO +1
- epic: E14
- cards: T35
- priority: P1
- size: S
- after: T34
- source: SEM triage, 2026-12-14 (greenput T23 gap: intake is inert until MAIL_EVENTS_SECRET is set)

## Problem

#185 added bounce and complaint intake, but it is inert: dl-leads `POST /mail-event` answers 404 until `MAIL_EVENTS_SECRET` exists (`services/leads/src/suppression.js`), and nothing calls `reportMailEvent` yet. The name is already listed for dl-leads (`services/leads/deploy.json` secrets, repo-index/secrets.md), and the runbook says the secret is set when the T22 sender is wired. Until then hard bounces and complaints cannot suppress an address.

## Users

GreenPut operations (CTO, who owns Doppler and Cloudflare); subscribers, who should not be mailed after a bounce or complaint.

## Outcome

dl-leads accepts authenticated mail events, and a hard bounce, complaint or third soft bounce suppresses the address.

## Scope

In: create `MAIL_EVENTS_SECRET` in Doppler duganlabs (value never in the repo), deploy dl-leads so it is pushed, confirm `POST /mail-event` no longer answers 404 without the secret and rejects a wrong one, and connect the provider's bounce and complaint events to `reportMailEvent`.
Out: the F7 ledger and F11 audit log writes (follow-up ACs on those briefs); the counters and scorecard route (greenput T32).
Tier 0: configuration and a check, no model needed. Worker CTO +1 because Doppler and the deploy are CTO's.

## Acceptance criteria

- [ ] `MAIL_EVENTS_SECRET` exists in Doppler duganlabs for dl-leads (and staging if staging is used), and no value appears in the repo, logs or PR.
- [ ] After the deploy, `POST /mail-event` without the secret or with a wrong one is rejected, and a correctly signed test event is accepted. `tools/secrets/drift.mjs` passes.
- [ ] A test hard bounce, complaint and third soft bounce each add the address to suppression, shown by a test or a staging check with a test address.
- [ ] The provider events reach `reportMailEvent`; if the provider side needs a setting outside the repo, the PR names it and who does it.
- [ ] Starts after greenput T34 (the sender declared on the tenants).

## Metrics

Mail events accepted by dl-leads: 0 today (404), target: bounce and complaint events recorded.

## Links

- services/leads/src/suppression.js; libs/greenput/src/unsubscribe.js (reportMailEvent)
- docs/runbooks/greenput-email-subscribe.md; greenput F21
