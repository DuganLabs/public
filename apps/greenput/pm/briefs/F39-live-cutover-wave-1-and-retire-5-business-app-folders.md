# F39 — Live cutover Wave 1 and retire 5 bespoke business app folders

- status: accepted
- owner: tpm
- epic: E19
- cards: T920103
- priority: P0
- size: L
- lane: cto
- tier: 3
- worker: CTO +1
- depends_on: greenput/T920101, greenput/T920102
- source: Warren mandate, 2026-12-19

## Problem

Even after the multi-tenant Worker and seed script are merged, live traffic for `hipowerinc`, `boxsized`, `theduganhouse`, `visitnorthwood`, and `warrenmd` still hits individual `apps/<domain>/www` Workers and keeps bespoke folders in `apps/`.

## Users

Visitors and leads of `hipowerinc.com`, `boxsized.com`, `theduganhouse.com`, `visitnorthwood.com`, and `warrenmd.com`.

## Outcome

Live D1 has `0023_tenant_site_configs.sql` applied and seeded, Cloudflare routes/Custom Hostnames serve all 5 Wave 1 domains through the GreenPut multi-tenant Worker, health/leads/consent are verified live, and `apps/{hipowerinc,boxsized,theduganhouse,visitnorthwood,warrenmd}/www` are deleted.

## Scope

In:
- Requires Warren's explicit production/D1/DNS approval (`AGENTS.md` Guardrail #5).
- Apply `services/leads/migrations/0023_tenant_site_configs.sql` to live D1.
- Seed manifests via `tools/greenput/seed-all-domains.mjs --sql`.
- Cut over Cloudflare routes/Custom Hostnames for `hipowerinc`, `boxsized`, `theduganhouse`, `visitnorthwood`, and `warrenmd`.
- Verify live HTTP health, lead intake, Turnstile, Consent Mode v2, and BaseNative iOS-foundation visual rendering.
- Delete `apps/{hipowerinc,boxsized,theduganhouse,visitnorthwood,warrenmd}/www` and retire their standalone Worker deploys.

Out:
- Executing DNS/D1 changes without Warren's explicit approval.
- Wave 2 domains (covered in `T920104`).

## Acceptance criteria

- [ ] Warren's explicit approval recorded before live D1 migration and Cloudflare DNS/route cutover.
- [ ] All 5 Wave 1 domains serve live from GreenPut multi-tenant Worker with verified health, leads, consent, and BaseNative visual parity.
- [ ] `apps/{hipowerinc,boxsized,theduganhouse,visitnorthwood,warrenmd}/www` removed from `main`.

## Metrics

5/11 domains migrated live to GreenPut multi-tenant hosting and retired from `apps/`.

## Links

- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Epics: `pm/EPICS.md`
