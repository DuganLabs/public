# F38 — Seed all 11 domains into GreenPut D1 manifests and parity test suite

- status: accepted
- owner: tpm
- epic: E19
- cards: T920102
- priority: P0
- size: M
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren mandate, 2026-12-19

## Problem

Only `hipowerinc` has an in-memory migration proof today. There is no deterministic seed generator or automated integration test proving all 11 DuganLabs domains convert to valid `SiteManifest` records, generate idempotent D1 SQL, and render cleanly through the multi-tenant Worker.

## Users

GreenPut operators and DuganLabs engineering executing live Waves 1 and 2 (`T920103`, `T920104`).

## Outcome

`tools/greenput/seed-all-domains.mjs` exports, validates, and generates deterministic idempotent D1 `INSERT OR REPLACE` SQL for ALL 11 domains (`basenative`, `boxsized`, `duganlabs`, `greenput`, `hipowerinc`, `pendingbusiness`, `t4bs`, `theduganhouse`, `visitnorthwood`, `warrendugan`, `warrenmd`), verified by `libs/greenput/test/all-11-domains-migration.test.mjs`.

## Scope

In:
- Add `tools/greenput/seed-all-domains.mjs` with `--check` and `--sql` modes covering all 11 domains.
- Validate every converted manifest via `validateSiteManifest` from `libs/basenative/src/builder.js`.
- Add `libs/greenput/test/all-11-domains-migration.test.mjs` proving all 11 domains seed, resolve by apex, `www`, and `private` hostnames, and render valid BaseNative HTML with lead-form/Turnstile/consent parity.

Out:
- Executing the SQL against live production D1 (requires Warren's explicit approval in `T920103`).

## Acceptance criteria

- [ ] `node tools/greenput/seed-all-domains.mjs --check` validates all 11 domain manifests with zero errors.
- [ ] `node tools/greenput/seed-all-domains.mjs --sql` emits deterministic, idempotent `INSERT OR REPLACE` statements for `tenant_site_configs` and `tenant_hostnames`.
- [ ] `node --test libs/greenput/test/all-11-domains-migration.test.mjs` passes for all 11 domains.

## Metrics

11/11 DuganLabs domains validated, seedable to D1, and passing multi-tenant render + parity tests.

## Links

- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Builder: `libs/basenative/src/builder.js`
- Tenant config: `libs/greenput/src/tenant-config.js`
- Epics: `pm/EPICS.md`
