# F15 — BaseNative declarative site and page builder (schema-driven composition)

- status: proposed
- owner: tpm
- epic: E17
- cards: T318475
- priority: P1
- size: L
- lane: cao
- tier: 3
- worker: CAO +1
- depends_on: basenative/T419204
- source: Warren architectural mandate, via Chief, 2026-12-19

## Problem

Today each new site requires bespoke wiring or a new apps/<domain> folder because BaseNative does not yet expose a single schema-driven site/page builder that composes full multi-page sites purely from declarative config.

## Users

GreenPut platform (consuming BaseNative builder per ADR 0008) and any BaseNative developer building config-driven sites.

## Outcome

A schema-validated, deterministic BaseNative site/page builder renders complete multi-page sites purely from JSON/data config using 100% BaseNative tokens, elements, components, and composites, with zero GreenPut dependencies.

## Scope

In: Declarative site/page schema + validator (brand tokens, pages, sections, forms, nav, legal/consent slots, SEO/OG metadata); deterministic BaseNative renderer composing only from @basenative/* primitives; ADR 0008 boundary test proving zero GreenPut imports; fixture-backed unit & snapshot tests.
Out: GreenPut tenant storage, domain routing, billing, or lead submission backends (tracked in greenput/F34-F36).

## Acceptance criteria

- [ ] Validated declarative site schema covers brand tokens, multi-page routes, sections, forms, navigation, legal/consent slots, and metadata.
- [ ] Builder composes 100% from BaseNative tokens, elements, components, and composites with zero custom CSS.
- [ ] Strictly honors ADR 0008: zero imports from libs/greenput or apps/greenput* (enforced by Nx boundary lint + test).
- [ ] CDO design ACs recorded before Ready and CDO +1 obtained before merge.
- [ ] Deterministic rendering unit/integration tests and repo CI pass (owner-free verification).

## Metrics

100% of standard customer site sections renderable from declarative schema with 0 lines of per-site UI code.

## Links

- ADR 0008 (BaseNative / GreenPut boundary): `docs/adr/0008-basenative-greenput-boundary.md`
- Epics: `pm/EPICS.md`
- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Architecture spec: `docs/architecture/basenative-builder-greenput-generator.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
