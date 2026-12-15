# F34 — Repeatable micro-site onboarding: close the gaps after new-app (synthetic, docs, preflight)

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +1
- epic: E14
- cards: T59, T60, T61
- priority: P1
- size: M
- after: F33
- source: TPM, 2026-12-14 (gaps found reading tools/synthetic, tools/scripts/new-app.mjs and docs/greenput/onboarding-micro-site.md after #181 and #182)

## Problem

F33 (#182) scaffolds a tenant site and prints a live-steps checklist, but three gaps remain on main:

- `tools/synthetic/signup-check.mjs --list` builds the Signup synthetic matrix (every 6 hours) from every apps/*/content.json and never reads deploy.json. A scaffolded site is blocked in production until its live steps are done, so it would go red in the synthetic before it exists.
- `docs/greenput/onboarding-micro-site.md` (the page repo-index links for onboarding) does not mention `new-app.mjs` or the checklist, and AGENTS.md's map still describes apps/<domain> as the "coming-soon kit" and libs/coming-soon as the landing library.
- Nothing checks the repo-side steps before the go-live PR. The checklist lists eight steps by hand; some are checkable from the repo (the sitekey's widget lists the domain in TURNSTILE_WIDGETS, the content.json tenant contract, brand assets committed, deploy.json still blocked).

## Users

The owner and CAO adding a micro-site; SEM, who reviews the go-live PR; the Signup synthetic's on-call.

## Outcome

A scaffolded site never turns the Signup synthetic red before it is live, the onboarding doc starts with the one command, and a read-only preflight tells CAO which steps are still open before the go-live PR.

## Scope

In: T59, the synthetic list skips a site whose production deploy is blocked (and says so in --list output or a log line); T60, the onboarding doc and the AGENTS.md map rows; T61, `node tools/scripts/new-app.mjs <domain> --preflight` (read-only: it writes nothing and calls no network).
Out: any live step (zone, DNS, D1 row, Doppler, Turnstile widget change, which stay with their owners in the checklist); the new directory layout (E12 F28, T47); consent or copy changes. Tier 1: small scripts and docs with tests, no cross-library judgment.

## Acceptance criteria

- [ ] T59: with a fixture site whose deploy.json has `stages.production.blocked`, `signup-check.mjs --list` omits it, and the existing 11 sites (none blocked today) are still all listed. A unit test in tools/synthetic/signup-check.test.mjs covers both.
- [ ] T59: a site gets back in the matrix by removing the `blocked` key in the go-live PR; no workflow file change is needed (.github/workflows stays untouched).
- [ ] T60: docs/greenput/onboarding-micro-site.md opens with `node tools/scripts/new-app.mjs <domain>`, links the AGENTS.md "New micro-site" section, and lists the eight live steps with the owner of each, as printed by `--checklist`.
- [ ] T60: the AGENTS.md map rows for `apps/<domain>/` and `libs/coming-soon/` match main (createTenant tenants; libs/coming-soon is a shim until F32). It does not claim libs/coming-soon is removed before T62 merges.
- [ ] T61: `new-app.mjs example.com --preflight` (after a scaffold) prints each repo-checkable step as ok or open: the content.json tenant contract (validateTenant), the sitekey's widget listing the domain in TURNSTILE_WIDGETS, brand assets present, deploy.json blocked or unblocked, a pm/ board present. It prints each non-repo step as "manual: <owner>" and exits 1 if any repo-checkable step is open.
- [ ] T61: a test covers a passing and a failing scaffold, and removes its throwaway site. The command makes no network call and writes no file.
- [ ] No secrets or personal data in the scripts, docs or fixtures.

## Metrics

Red Signup synthetic jobs caused by a not-yet-live scaffold: target 0. Manual edits needed between `new-app` and the go-live PR: tracked per onboarding (F33 target is none).

## Links

- tools/synthetic/signup-check.mjs, tools/scripts/new-app.mjs
- docs/greenput/onboarding-micro-site.md, AGENTS.md ("New micro-site")
- duganlabs F33 (#182), E14 in pm/EPICS.md
