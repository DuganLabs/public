# F20 — GTM CI: validate, diff and publish through the GTM API, with dev, stg and prd environments

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E10
- cards: T22
- priority: P1
- size: M
- after: F19
- regulation: GDPR Art. 5(2) (accountability, change history)
- lawyer_review: no
- source: Chief, 2026-12-05 (the owner's scope update)
- prs: 

## Problem

GTM is optional. For apps that opt in, changes to the container in the repo need a safe, reviewable path to live: validated on every PR, diffed against what's live, and published to the right environment without anyone holding credentials by hand. CI publish does not run for apps that have not opted in.

## Users

Owner; SEM; reviewers.

## Outcome

For opted-in apps, CI validates the generated container on every PR, posts a diff against the live workspace, and publishes through the GTM API to dev, then stg, then prd on merge, with credentials only from Doppler. Other apps are skipped.

## Scope

In: GitHub Actions job that runs only for apps that opt in, a GTM API service account (credentials in Doppler, read in CI only), GTM environments dev/stg/prd per opted-in container with snippets wired by the loader (F21) when GTM is on, validate, diff and publish steps, version notes linking the PR, a rollback command.
Out: Creating the Google accounts (owner step, flagged to Chief).

## Acceptance criteria

- [ ] PRs that touch `libs/gtm` run validate (schema plus consent rules from F19) and post a human-readable diff of tags, triggers and variables against live, only for opted-in apps.
- [ ] Merge to main publishes to dev automatically; stg and prd publish from a promotion step, and each version notes the PR URL.
- [ ] Credentials come only from Doppler; the job fails closed if they're missing, and no credential appears in logs or the repo.
- [ ] A rollback republishes the previous version in one command.
- [ ] Google service-account setup and any spend are escalated to Chief before work starts.

## Metrics

Publishes with a linked PR (target 100%); failed publishes.

## Links

- Epic: pm/EPICS.md
- Depends on: F19, F21, Doppler, GitHub Actions.
