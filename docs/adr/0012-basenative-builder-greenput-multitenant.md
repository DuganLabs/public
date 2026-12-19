# ADR 0012 — BaseNative Builder & GreenPut Multi-Tenant Generator (Zero New `apps/<business>` Folders)

- Status: **proposed**
- Date: 2026-12-19
- Owner: CAO (aligned with CDO taxonomy/generation contract & TPM `E17` board cards)
- Companion spec: [`docs/architecture/basenative-builder-greenput-generator.md`](../architecture/basenative-builder-greenput-generator.md)

## Context

Today, onboarding a new business or customer site (such as the HiPowerInc pilot at `apps/hipowerinc/www/`) requires running `node tools/scripts/new-app.mjs <domain>`, committing a new `apps/<business>/www/` folder with its own `wrangler.toml`, `deploy.json`, `content.json`, `brand/` assets, and `src/index.js` Worker, and deploying a dedicated Cloudflare Worker (`gp-hipowerinc`).

This per-business monorepo folder model does not scale to self-serve or high-volume GreenPut customer onboarding: every new customer requires git commits, PRs, CI runs, and a new Cloudflare Worker. Meanwhile, the repo already has the two foundational pieces needed for zero-code multi-tenant generation:
- **BaseNative Builder packages** (`apps/basenative-framework/workspace/packages/builder` and `visual-builder`, plus `@basenative/theme`, `@basenative/components`, and `@basenative/tenant`).
- **GreenPut multi-tenant Worker & leads backend** (`apps/greenput-platform/workspace/apps/tenant-site/src/index.ts` holding `*.greenput.com/*` plus Cloudflare for SaaS custom-hostname resolution, and `services/leads` D1 `tenants` / `contractors` / `routing_rules` / `consent_ledger` / `privacy_inventory`).

## Decision

1. **Strict ADR 0008 Dependency Boundary:**
   - **BaseNative (`@basenative/*`) NEVER imports GreenPut (`@duganlabs/greenput`, `@greenput/*`, `services/leads`).** `@basenative/builder` is a pure, domain-agnostic declarative site compiler/renderer that takes a validated `SiteManifest` + `BrandConfig` and produces deterministic SSR HTML + canonical BaseNative CSS + minimal islands.
   - **GreenPut (`libs/greenput`, `apps/greenput-platform`) consumes `@basenative/builder`** as its rendering engine and injects GreenPut-specific runtime concerns (lead submission endpoints, Turnstile site keys, consent ledger/CMP wiring, tenant routing, billing/booking) purely through typed props/callbacks and Worker middleware.
   - A CI import-graph check enforces that zero files under `apps/basenative-framework/**` or `libs/basenative/**` import any GreenPut package or `services/leads`.

2. **Declarative BaseNative Builder Schema (Zero Raw HTML/CSS Escape Hatches):**
   - A site is defined by a versioned JSON `SiteManifest` (`schemaVersion: 1`) containing:
     - `brand`: ADR 0011 `BrandConfig` (auto-derived WCAG 2.2 AA canonical BaseNative tokens via `@basenative/theme`, including automatic 1px ring on light fills `< 3:1`).
     - `pages[]`: Each page selects one of the **5 Tier-4 Page Templates** (`LandingPage`, `LegalProsePage`, `PasskeyAuthPage`, `AdminConsolePage`, `InteractiveAppPage`) and an ordered `sections[]` array referencing **only registered Tier-3 Composite IDs** with typed, schema-validated props/slots.
   - Schema validation (Zod / JSON Schema) **hard-rejects** unknown composite IDs, raw HTML strings, inline `style` attributes, `<style>` blocks, and any CSS field. Custom visual needs are served exclusively by adding CDO-approved variants/composites to `@basenative/*`.

3. **GreenPut Multi-Tenant Config Store, Routing & Zero-Monorepo Onboarding:**
   - Extend the existing GreenPut / `services/leads` D1 schema with versioned `tenant_site_configs` (immutable version rows for instant rollback) backed by Cloudflare KV/R2 for edge-cached compiled manifests and HTML fragments. Existing `services/leads` tables (`0001`–`0022`) remain untouched and backwards-compatible.
   - `greenput-tenant` (`apps/greenput-platform/workspace/apps/tenant-site`) serves all tenant sites across `<slug>.greenput.com` and verified custom apex/`www`/`private.*` hostnames via Cloudflare for SaaS, canonicalizing subdomain traffic with a 301 redirect once `custom_domain_status = 'active'`.
   - New businesses onboard through a guided GreenPut provisioning flow (brand config + Builder manifest + Turnstile hostname + Cloudflare for SaaS custom hostname + `services/leads` tenant/consent/privacy-inventory registration) with **zero git commits, zero PRs, and zero new `apps/<business>` folders**.

4. **HiPowerInc Migration Proof & Legacy `apps/<business>` Retirement:**
   - `apps/hipowerinc/www` (`gp-hipowerinc`) is the reference migration proof: export `content.json` to a `SiteManifest` in `tenant_site_configs`, verify 100% parity on staging (`#ffe600` + `#a39300` ring, `privateForm: true`, `sms-v1` consent, Turnstile, passkey gate, leads pipeline), cut over DNS/custom hostnames with instant Worker rollback, and retire `apps/hipowerinc/www` after a 14-day soak.
   - Once the HiPowerInc migration proof succeeds, a CI guard (`tools/ci/no-new-business-apps.mjs` in `tools/ci/guard.sh`) blocks adding any new `apps/<business>` folder to the monorepo.

## Consequences

- Onboarding a new GreenPut business drops from a multi-file PR + Worker deployment to a 60-second config-only operation with automatic WCAG 2.2 AA branding and compliance wiring.
- BaseNative remains cleanly open-source and reusable outside GreenPut (strict ADR 0008 compliance).
- `E17` PM cards (`basenative/T318475`, `greenput/T462819`, `greenput/T591734`, `greenput/T683951`) map 1:1 to this ADR and its companion spec.

## Alternatives Considered

- **Keep scaffolding `apps/<business>` folders via `new-app.mjs`:** Rejected — requires monorepo code changes and a dedicated Cloudflare Worker for every customer.
- **Let tenants upload custom CSS or HTML templates:** Rejected — breaks WCAG 2.2 AA guarantees, introduces XSS/CSP risk, and violates Warren's zero-custom-UI mandate (ADR 0011).
- **Embed GreenPut lead/billing logic inside `@basenative/builder`:** Rejected — violates ADR 0008.

## Related

- [ADR 0001 — BaseNative is source of truth](0001-basenative-is-source-of-truth.md)
- [ADR 0008 — BaseNative / GreenPut boundary](0008-basenative-greenput-boundary.md)
- [ADR 0011 — 100% BaseNative Unification & Zero Custom UI](0011-basenative-unification-zero-custom-ui.md)
- [`docs/architecture/basenative-builder-greenput-generator.md`](../architecture/basenative-builder-greenput-generator.md)
