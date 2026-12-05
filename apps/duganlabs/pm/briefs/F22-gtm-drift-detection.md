# F22 — Drift detection between the live GTM container and the repo

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E10
- cards: T24
- priority: P2
- size: S
- after: F20
- regulation: GDPR Art. 5(2) (accountability)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's scope update)
- prs: 

## Problem

For apps that have opted into GTM, someone can still edit a container in the GTM web UI, and a tag added by hand can fire without consent while the repo still looks right. Apps that have not opted in are out of scope.

## Users

Owner; CTO (monitoring).

## Outcome

A scheduled job compares each opted-in app's live published container and workspace with the generated container from the repo, and alerts on any difference. It does not run for apps that have not opted in.

## Scope

In: a scheduled GitHub Actions or Cloudflare cron job, only for opted-in apps, using the same read-only Doppler credentials, a normalized diff, an alert to the owner and CTO, an optional auto-revert to the repo version for prd.
Out: Fixing drift automatically without review (off by default).

## Acceptance criteria

- [ ] The job runs at least daily for every opted-in container and environment, and skips apps that have not opted in.
- [ ] Any difference in tags, triggers, variables or consent settings opens an alert with the diff (no credentials or personal data in it).
- [ ] A non-essential tag without consent settings found live is flagged as high severity.
- [ ] A clean run is recorded, so silence means checked, not broken.

## Metrics

Days with drift (target 0); time from drift to fix.

## Links

- Epic: pm/EPICS.md
- Depends on: F19, F20, Doppler.
