# F35 — Zero-monorepo business onboarding workflow in GreenPut (config/UI + automated provisioning)

- status: in_progress
- owner: tpm
- epic: E17
- cards: T591734
- priority: P1
- size: M
- lane: sem
- tier: 3
- worker: SEM +1
- depends_on: greenput/T462819
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

Even with a dynamic tenant engine, onboarding must be repeatable through GreenPut config/UI without engineers hand-editing monorepo code or running new-app scaffolding.

## Users

GreenPut operators onboarding new contractor businesses.

## Outcome

Onboarding a new GreenPut business takes a single validated config/UI submission in GreenPut, immediately serving a 100% BaseNative site with compliance and lead flows wired.

## Scope

In: Validated GreenPut tenant create/update API + 100% BaseNative onboarding UI; automated preflight validation (brand contrast, schema, consent v2, domain mapping); end-to-end fixture test creating a brand-new tenant and serving its live HTML/lead flow with zero monorepo file additions.
Out: Migrating existing HiPowerInc production traffic (greenput/F36).

## Acceptance criteria

- [x] A new business can be provisioned via GreenPut config/UI with zero changes to DuganLabs/public.
- [ ] Onboarding UI renders 100% from BaseNative (honoring E16) with CDO design ACs before Ready and CDO +1 before merge.
- [ ] Preflight validation rejects invalid schemas, missing consent v2 fields, or broken brand contrast before activation.
- [x] End-to-end automated test proves a newly onboarded tenant renders and accepts a test lead without touching git/monorepo files (owner-free verification).

## Metrics

Time to onboard a new GreenPut business reduced to config/UI submission; 0 monorepo PRs required.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Architecture spec: `docs/architecture/basenative-builder-greenput-generator.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
