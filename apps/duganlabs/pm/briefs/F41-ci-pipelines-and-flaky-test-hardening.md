# F41 — CI pipelines and flaky test hardening

- status: accepted
- owner: tpm
- epic: E20
- cards: T930102
- priority: P0
- size: M
- lane: cto
- tier: 3
- worker: CTO +1
- source: Warren mandate, 2026-12-19

## Problem

Three known reliability gaps slow down CI and Windows development: `tools/ci/guard.sh` does not run `tools/greenput/seed-all-domains.mjs --check`, `libs/greenput/test/t63-analytics-beacon.test.mjs` breaks on Windows URL paths, `libs/basenative/test/login-race.test.mjs` relies on a brittle 40ms timer, and `services/leads/test/retention-t18.test.mjs` intermittently throws `audit_sink_error` in CI.

## Users

All DuganLabs engineers and AI agents running PR verification and local tests.

## Outcome

Every PR validates all 11 domain manifests in `guard.sh`, and the 3 flaky/Windows-broken test suites pass deterministically.

## Scope

In:
- Add `node tools/greenput/seed-all-domains.mjs --check` to `tools/ci/guard.sh`.
- Fix `libs/greenput/test/t63-analytics-beacon.test.mjs` using `fileURLToPath`.
- Fix `libs/basenative/test/login-race.test.mjs` brittle 40ms wait with bounded polling.
- Diagnose and fix `services/leads/test/retention-t18.test.mjs` intermittent `audit_sink_error`.

Out:
- Modifying `.github/workflows/*.yml` unless required.

## Acceptance criteria

- [ ] `tools/ci/guard.sh` runs `node tools/greenput/seed-all-domains.mjs --check`.
- [ ] `t63-analytics-beacon.test.mjs`, `login-race.test.mjs`, and `retention-t18.test.mjs` pass deterministically locally and in CI.

## Metrics

0 known flaky or Windows-broken tests across `libs/basenative`, `libs/greenput`, and `services/leads`.

## Links

- Guard: `tools/ci/guard.sh`
- Standards: `standards/ci.md`
- Epics: `pm/EPICS.md`
