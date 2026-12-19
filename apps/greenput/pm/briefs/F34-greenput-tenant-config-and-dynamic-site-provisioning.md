# F34 — GreenPut tenant configuration schema and data-driven site provisioning engine

- status: proposed
- owner: tpm
- epic: E17
- cards: T462819
- priority: P1
- size: L
- lane: cao
- tier: 3
- worker: CAO +1
- depends_on: basenative/T318475
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

Onboarding a new GreenPut customer currently requires scaffolding a new apps/<business> folder, wrangler.toml, and bespoke Worker deploy in DuganLabs/public.

## Users

GreenPut platform operators and trade contractor businesses hosted on GreenPut.

## Outcome

GreenPut resolves a business by hostname from tenant configuration data, binds lead forms, consent v2, and feature flags, and renders the full site dynamically through the BaseNative builder with zero monorepo code changes.

## Scope

In: Tenant config data schema & validator (domains/subdomains, single brand config, copy, pages, lead forms, compliance/consent v2, feature flags); dynamic hostname router feeding validated config into BaseNative builder; integration with existing GreenPut leads/consent/Turnstile pipelines; automated multi-tenant fixture tests.
Out: Self-serve onboarding UI (greenput/F35) and live HiPowerInc cutover (greenput/F36).

## Acceptance criteria

- [ ] GreenPut stores complete business site config as validated data (routing, brand, copy, pages, lead forms, compliance/consent v2, feature flags).
- [ ] Dynamic runtime resolves incoming hostnames and renders the complete web presence through the BaseNative builder (basenative/F15) with zero per-business monorepo app code.
- [ ] Preserves Warren's Dec 14 GreenPut v2 consent statement, Turnstile protection, and lead routing automatically for every data-configured tenant.
- [ ] Dependency direction strictly follows ADR 0008 (greenput -> basenative only).
- [ ] Automated multi-tenant integration tests and repo CI pass (owner-free verification).

## Metrics

0 new apps/<business> directories or bespoke Worker deploys required to serve a new GreenPut tenant.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Architecture spec: `docs/architecture/basenative-builder-greenput-generator.md`
