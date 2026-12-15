# F33 — Signup synthetic: say which apexes were actually exercised, not just green

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +1
- epic: E14
- cards: T828534
- priority: P1
- size: S
- design_ac: N/A, no UI
- source: TPM groom-13, 2026-12-15 (read tools/synthetic/signup-check.mjs and docs/org/SIGNUP-MONITORING.md; foundation priority 2, signup working on every apex)
- prs: 

## Problem

Warren's priority 2 is signup working on every apex. The Signup synthetic (every 6 hours) proves it per apex, but when Cloudflare serves the GitHub runner a managed challenge (HTTP 403, cf-mitigated: challenge) the check logs a ::warning:: and returns without failing, so the job is green while that apex's form, CSP and intake were not exercised (tools/synthetic/signup-check.mjs, the isEdgeChallenge branches). docs/org/SIGNUP-MONITORING.md says those domains are covered by manual real-browser submits. Nothing in a run says which of the 11 apexes were exercised and which were challenged, so "green" cannot be read as "signup works on every apex". How many apexes are challenged today is not known to the TPM (no access to the run history); reporting it is the first AC.

## Users

The owner, who wants proof that signup works on every apex; CAO and SEM, who read the synthetic; whoever is on call for it.

## Outcome

Every run states, per apex, whether signup was exercised or skipped because Cloudflare challenged the runner, so a green run can be trusted and a skipped apex is visible and tracked.

## Scope

In: tools/synthetic/signup-check.mjs and its unit test; .github/workflows/signup-synthetic.yml only if the summary needs a step; docs/org/SIGNUP-MONITORING.md.
Out: weakening zone security or adding any Turnstile bypass (the doc forbids both); changing the rule that a challenge is a warning, not a red job; real-send or email proofs (post-customers); any D1 write.

## Acceptance criteria

- [ ] Each site job prints one line per apex, `SIGNUP-COVERAGE <domain>: exercised` or `SIGNUP-COVERAGE <domain>: challenged (not exercised)`, and, when GITHUB_STEP_SUMMARY is set, appends the same row to the job summary. A challenged apex is never reported as exercised.
- [ ] A failure still exits 1 as today, and a challenge stays a warning, not a red job.
- [ ] A unit test in tools/synthetic/signup-check.test.mjs covers the exercised and the challenged outcomes with a stubbed fetch, and the existing tests still pass.
- [ ] The PR body or a comment on the card states how many of the 11 apexes were challenged on the most recent scheduled run, and lists them.
- [ ] docs/org/SIGNUP-MONITORING.md documents the two outcomes and names the manual real-browser check for challenged apexes, with no zone-security change.
- [ ] No secrets or personal data in logs, summaries or the PR.

## Metrics

Apexes exercised per scheduled run (target: 11 of 11, or each unexercised apex listed with its manual check).

## Links

- tools/synthetic/signup-check.mjs
- docs/org/SIGNUP-MONITORING.md
- .github/workflows/signup-synthetic.yml
- libs/greenput/test/apex-signup.test.mjs (the PR-time twin, which runs every real Worker entry)
