# F7 — Visual QA gate in CI

- status: proposed
- owner: tpm
- tier: 0
- worker: CDO +1
- epic: E6
- cards: T11
- priority: P2
- size: M
- lane: sem
- source: CDO design audit, 2026-12-05

## Problem

The only brand gate is the SVG hash test. Nothing renders pages, so overflow, a missing label, or a wrong favicon can ship. `libs/coming-soon/scripts/ui-screenshots.mjs` exists and is not a gate. CI spend is the owner's money, so the check runs locally first and in few jobs.

## Users

Owner. The SEM, reviewing a UI pull request.

## Outcome

One local command renders each domain at the three widths in both schemes and fails on the defects the hash test cannot see. CI starts report-only, then fails the job.

## Scope

In: `libs/coming-soon/scripts/`, `tools/audit/post-deploy.sh`, `tools/brand/shots.mjs`, and the CI workflow, reusing helpers that already exist.
Out: a new screenshot service, and a job that runs before the local command works.

## Acceptance criteria

- [ ] One script renders each live or staging domain at 375, 768, and 1280, light and dark. It fails on horizontal overflow, a missing `lang`, a missing theme-color pair, an absent mono favicon, or an unlabelled control, and it saves PNGs to an artifact path.
- [ ] It runs locally with one command, and post-deploy (report-only first, then fail), reusing existing helpers.
- [ ] The script output is what a PR uses for the screenshot QA criterion. Nothing is called done without reading the result.

## Metrics

none

## Links

- `libs/coming-soon/scripts/ui-screenshots.mjs`
- `tools/audit/post-deploy.sh`
- `tools/brand/shots.mjs`
