# F37 — Wire live GreenPut multi-tenant Worker to D1 and BaseNative builder

- status: accepted
- owner: tpm
- epic: E19
- cards: T920101
- priority: P0
- size: L
- lane: cao
- tier: 3
- worker: CAO +1
- source: Warren mandate, 2026-12-19

## Problem

`apps/greenput-platform/workspace/apps/tenant-site/src/index.ts` still renders tenants using bespoke HTML/CSS strings in `render.ts` and `surface-pages.ts`, and is not wired to resolve hostnames from D1 `tenant_site_configs` + `tenant_hostnames` and render through `libs/basenative/src/builder.js`.

## Users

All visitors and owners across all 11 DuganLabs domains served through GreenPut multi-tenant hosting.

## Outcome

The live GreenPut `tenant-site` Worker resolves hostnames from D1 `tenant_site_configs` + `tenant_hostnames` and renders 100% through `libs/basenative/src/builder.js` with full lead-form, Turnstile, Consent Mode v2, and private passkey gate parity, replacing bespoke HTML/CSS strings.

## Scope

In:
- Wire `apps/greenput-platform/workspace/apps/tenant-site/src/index.ts` to query D1 `tenant_site_configs` + `tenant_hostnames` (via shared config helper) and render matching `SiteManifest` records through `libs/basenative/src/builder.js`.
- Remove or bypass bespoke inline HTML/CSS in `tenant-site/src/{index,render,surface-pages}.ts` where replaced by the builder.
- Preserve lead-form intake, Turnstile, Consent Mode v2, and private passkey gate parity.

Out:
- Modifying protected D1 migration files in `services/leads/migrations/` or applying live D1 migrations (covered in `T920103`).
- Live DNS cutover (covered in `T920103`/`T920104`).

## Acceptance criteria

- [ ] `apps/greenput-platform/workspace/apps/tenant-site/src/index.ts` resolves hosts from D1 `tenant_site_configs` + `tenant_hostnames` and renders via `libs/basenative/src/builder.js`.
- [ ] Lead form submission, Turnstile verification, Consent Mode v2, and private gate routes remain functional and tested.
- [ ] All affected tests and builds pass (`pnpm exec nx affected -t check test build`).

## Metrics

100% of manifest-backed tenant requests served through `libs/basenative/src/builder.js` with zero bespoke HTML strings.

## Links

- ADR 0008: `docs/adr/0008-basenative-greenput-boundary.md`
- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Schema: `services/leads/migrations/0023_tenant_site_configs.sql`
- Epics: `pm/EPICS.md`
