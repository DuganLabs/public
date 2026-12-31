# Architecture Spec — BaseNative Builder & GreenPut Multi-Tenant Generator

For the supported external JSON profile and owner import flow, see [GreenPut Sites](greenput-sites-editor.md#external-template-authoring). The internal manifest examples below are compiler references.

- **ADR:** [ADR 0012](../adr/0012-basenative-builder-greenput-multitenant.md)
- **Baseline commit audited:** `83986316` (2026-12-19 PT)
- **PM Epics:** `E17` (GreenPut + BaseNative Builder, ADR 0008), `E19` (Live 11-Domain Migration & Retirement)
- **Owners:** CAO (builder engine, tenant store, routing, CI guard), CDO (templates/composites, onboarding UX QA), TPM (board cards), SEM (merges)

> [!NOTE]
> **E19 Implementation Status (2026-12-19, PRs `#512`, `#518`, `#519`):**
> - **Root-workspace multi-tenant Worker (`services/tenant-site/`):** Added directly under `services/*` in the root pnpm workspace so it consumes `@duganlabs/basenative` and `@duganlabs/greenput` via `workspace:*` without nested-workspace hacks or new `apps/<business>` folders. Resolves hosts via `createD1TenantConfigStore(env.DB)` (exact `0004` + `0023_tenant_site_configs.sql` schema) or `createLeadsBindingConfigStore(env.LEADS)` fallback, renders public pages 100% via `renderSitePage()`, and preserves `/api/lead`, Turnstile, Consent Mode v2 + `Sec-GPC: 1`, and `private.*` passkey gate routing (`apps/greenput-platform/workspace/apps/tenant-site` remains untouched until convergence).
> - **11-domain D1 seed generator (`tools/greenput/seed-all-domains.mjs`):** Supports `--check` (enforced in `tools/ci/guard.sh` check #16 when deps are installed) and `--sql` emitting deterministic, idempotent `INSERT OR IGNORE`/`INSERT OR REPLACE` SQL for all 11 tenants, 11 published configs, and 43 hostnames (11 apex + 11 `www` + 11 `private` + 10 `<slug>.greenput.com`).
> - **Live cutover status:** Wave 1 (`greenput/T920103`) and Wave 2 (`greenput/T920104`) live D1 migration, Cloudflare route/Custom Hostname cutovers, and retirement of bespoke `apps/<domain>/www` folders + `apps/duganlabs-private` remain queued on the board gated on Warren's explicit production/D1/DNS approval.

---

## 1. Strict ADR 0008 Dependency Boundary

```
+-------------------------------------------------------------------+
|  GreenPut Layer (Proprietary / Multi-Tenant Platform)             |
|  - apps/greenput-platform/workspace/apps/tenant-site (Worker)     |
|  - apps/greenput-platform/workspace/apps/api (Provisioning API)   |
|  - libs/greenput (createTenant, consent/CMP, Turnstile, routing)  |
|  - services/leads (D1: tenants, leads, consent_ledger, billing)   |
+-------------------------------------------------------------------+
                  |  consumes via typed props & pure render() calls
                  v  (ONE-WAY DEPENDENCY — NEVER REVERSED)
+-------------------------------------------------------------------+
|  BaseNative Layer (Open-Source Design System & Pure Builder)      |
|  - @basenative/builder        (SiteManifest schema + compiler)    |
|  - @basenative/visual-builder (Interactive manifest editor UI)    |
|  - @basenative/theme          (deriveTheme -> canonical --color-*)|
|  - @basenative/components     (Tier 1-4 Elements..Page Templates) |
|  - @basenative/tenant         (Host-agnostic tenant context)      |
|  - @basenative/server         (Deterministic SSR HTML serializer) |
+-------------------------------------------------------------------+
```

**Enforcement rules:**
1. Zero imports from `@duganlabs/greenput`, `@greenput/*`, `libs/greenput`, `apps/greenput-platform`, or `services/leads` anywhere under `apps/basenative-framework/**` or `libs/basenative/**`.
2. `@basenative/builder` never calls Cloudflare APIs, D1, KV, R2, or `LEADS` service bindings directly; it is a pure `(manifest, runtimeHooks) => { html, css, headers, etag }` compiler.
3. GreenPut injects runtime endpoints (e.g., `leadForm.action = "/api/leads"`, `turnstileSiteKey`, `cmpConfig`, `passkeyAuthUrl`) as data props into registered Tier-3 Composites.
4. Enforced in CI by `tools/ci/guard.sh` (boundary import check alongside existing Nx module-boundary tags).

---

## 2. Declarative BaseNative Builder Schema & Architecture

Builds directly on existing packages in `apps/basenative-framework/workspace/packages/builder/src/` (`state.js`, `codegen.js`, `dom-render.js`, `escape.js`, `palette.js`, `inspector.js`) and `packages/visual-builder/src/` (`renderer.js`, `serializer.js`, `component-palette.js`).

### 2.1 `SiteManifest` Contract (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "siteId": "hipowerinc",
  "lang": "en-US",
  "brand": {
    "primary": "#ffe600",
    "secondary": null,
    "ring": null,
    "mark": "hipowerinc",
    "logoUrl": null,
    "surface": "neutral",
    "description": "HiPowerInc, powered by GreenPut. Coming soon.",
    "og": { "title": "HiPowerInc" }
  },
  "navigation": {
    "header": { "ctaLabel": "Send request", "ctaHref": "#lead-form", "showOwnerLogin": true },
    "footer": { "legalLinks": ["/privacy", "/terms"], "showPrivacySettings": true }
  },
  "pages": [
    {
      "path": "/",
      "template": "LandingPage",
      "meta": { "title": "HiPowerInc", "description": "HiPowerInc, powered by GreenPut.", "noindex": true },
      "sections": [
        {
          "id": "hero-1",
          "type": "hero",
          "props": {
            "headline": "A new site is on the way",
            "subheadline": "More details are coming soon."
          }
        },
        {
          "id": "signup-1",
          "type": "lead-capture-form",
          "props": {
            "mode": "email-signup",
            "submitLabel": "Notify me",
            "doubleOptIn": true
          }
        }
      ]
    },
    {
      "path": "/privacy",
      "template": "LegalProsePage",
      "meta": { "title": "Privacy Policy — HiPowerInc" },
      "sections": [
        { "id": "privacy-doc", "type": "legal-document", "props": { "docKey": "privacy" } }
      ]
    }
  ]
}
```

### 2.2 Hard Schema Validation Rules (Zero Escape Hatches)
- `template` MUST be one of the 5 Tier-4 Page Templates: `LandingPage`, `LegalProsePage`, `PasskeyAuthPage`, `AdminConsolePage`, `InteractiveAppPage`.
- `sections[].type` MUST be a registered Tier-3 Composite ID in `@basenative/components/registry`.
- **Forbidden keys / payloads (rejected at parse time):** any key named `style`, `css`, `className`, `rawHtml`, `innerHTML`, `script`, or visual-override prop keys (`color`, `background`, `backgroundColor`, `borderColor`, `fontFamily`, `fontSize`) inside `sections[].props`, or any string value containing `<script`, `<style`, `javascript:`, raw hex/rgb/hsl colour strings, or inline `style=`.
- `brand` is validated by `@basenative/theme` (`deriveTheme` WCAG 2.2 AA contrast + `±5°` OKLCH hue + mandatory 1px ring on light fills `< 3:1`).
- Logos/marks are URLs/keys to raster/sanitized SVG image assets — never injected CSS.

### 2.3 Deterministic Compiler / Renderer Pipeline & Perf Budget
1. **Validate:** `validateSiteManifest(manifest)` (Zod schema + `deriveTheme(manifest.brand)` contrast gate).
2. **Resolve:** Map `template` and `sections[].type` to registered `@basenative/components` SSR renderers.
3. **Emit:** Produce deterministic, escaped SSR HTML (via `@basenative/server` + `builder/src/escape.js`), inlined canonical `brand.<siteId>.css` (unprefixed `--color-*` roles per ADR 0011), and CSP-clean nonces/hashes.
4. **Budgets:** Core runtime JS `<= 10 KB` gzipped; initial HTML + inlined CSS `<= 35 KB` gzipped; tenant media limits (`logoUrl` sanitized SVG/PNG/WebP `<= 150 KB`, section images `<= 500 KB` each, R2-hosted with immutable cache headers); 0-CLS reserved heights for Turnstile and `#auth-status`; deterministic output (same manifest + BaseNative version = byte-identical HTML/hash).
5. **CLI:** `pnpm bn-builder validate <manifest.json>`, `pnpm bn-builder preview <manifest.json>`, and `pnpm bn-builder diff <a.json> <b.json>` for local & CI verification.

---

## 3. GreenPut Multi-Tenant Config Store, Routing & Provisioning Flow

### 3.1 Storage Schema (Extending `services/leads` + GreenPut D1 Without Breaking Existing Tables)

Existing `services/leads` migrations (`0001_leads.sql` through `0022_lead_sale_share_opt_out.sql`, including `0004_tenants_routing.sql` `tenants`, `contractors`, `routing_rules`) remain 100% intact. Add a new migration (`0023_tenant_site_configs.sql` in `services/leads` or GreenPut D1) plus edge cache:

```sql
-- Immutable versioned Builder manifests per tenant (supports instant rollback)
CREATE TABLE IF NOT EXISTS tenant_site_configs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id       INTEGER NOT NULL REFERENCES tenants (id),
  version         INTEGER NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
  schema_version  INTEGER NOT NULL DEFAULT 1,
  manifest_json   TEXT NOT NULL,          -- Validated SiteManifest JSON (zero secrets/PII)
  manifest_sha256 TEXT NOT NULL,          -- Deterministic content hash / ETag
  published_at    TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (tenant_id, version)
);
CREATE INDEX IF NOT EXISTS tenant_site_configs_active
  ON tenant_site_configs (tenant_id, status, version DESC);

-- Hostname-to-tenant routing table (apex, www, private.*, <slug>.greenput.com)
CREATE TABLE IF NOT EXISTS tenant_hostnames (
  hostname        TEXT PRIMARY KEY,       -- lowercased FQDN, e.g. hipowerinc.com, private.hipowerinc.com
  tenant_id       INTEGER NOT NULL REFERENCES tenants (id),
  role            TEXT NOT NULL CHECK (role IN ('public_apex', 'public_www', 'private_owner', 'subdomain')),
  cf_hostname_id  TEXT,                   -- Cloudflare for SaaS custom hostname ID (nullable for *.greenput.com)
  ssl_status      TEXT NOT NULL DEFAULT 'pending', -- pending | active | failed
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS tenant_hostnames_tenant ON tenant_hostnames (tenant_id, role);
```

**Edge Cache (KV + R2):**
- **KV (`TENANT_CONFIG_KV`):** Keyed by `host:<hostname>` → `{ tenantId, role, canonicalOrigin, activeVersion, manifestKey }` (sub-ms edge lookup; invalidated on publish/rollback).
- **R2 (`TENANT_BUILDS_R2`):** Stores compiled `manifests/<tenantId>/v<version>/manifest.json` and pre-compiled `brand.css` / OG assets keyed by `manifest_sha256`.

### 3.2 Host & Subdomain Routing (`greenput-tenant` Worker)

Extends `apps/greenput-platform/workspace/apps/tenant-site/src/index.ts`:
1. Normalize `url.hostname` (lowercase, strip port).
2. If hostname is in `RESERVED_SUBDOMAINS` (`api`, `brand`, `mail`, `www`, etc.), apply existing reserved-host handling (never resolve as a tenant).
3. Lookup `host:<hostname>` in `TENANT_CONFIG_KV` (fallback to D1 `tenant_hostnames` + populate KV):
   - **`role = 'subdomain'` (`<slug>.greenput.com`):** If tenant has an active `public_apex` custom hostname (`ssl_status = 'active'`), return `301` to `https://<custom_apex><path>` (matching existing `tenantOriginFor()` SEO consolidation). Otherwise render public site.
   - **`role = 'public_www'`:** `301` to `https://<public_apex><path>`.
   - **`role = 'public_apex'`:** Render public `SiteManifest` page via `@basenative/builder`, attaching GreenPut CMP/consent, Turnstile, and `/api/leads` handler. `/app/*` redirects to `https://private.<apex>`.
   - **`role = 'private_owner'` (`private.<domain>`):** Enforce shared WebAuthn passkey gate (`libs/basenative/src/auth/`), then render owner hub, `/lead-form` (when `privateForm: true`), leads view, and site-config editor.
4. Unknown hostnames return a BaseNative `404` error shell (no tenant enumeration).

### 3.3 Automated Provisioning & Zero-Monorepo Onboarding UX

**Provisioning Pipeline (triggered by GreenPut API — zero git commits, zero PRs):**
1. **Brand & Manifest Step:** Business enters name, trade, primary colour, optional logo, services, and picks starter sections from Tier-3 Composites. UI live-previews using `@basenative/visual-builder` and runs `deriveTheme()` to show real-time WCAG 2.2 AA light/dark contrast + automatic 1px ring if needed.
2. **Tenant & Compliance Registration:** API creates/updates `tenants` row in `services/leads` D1, initializes default `routing_rules`, registers the tenant in `privacy_inventory` (`services/leads/src/privacy-inventory.js`), binds standard `consent-ledger` versions (`CONSENT_TEXT_FORM_V1`, optional `sms-v1`), and writes `tenant_site_configs` v1 (`status = 'published'`).
3. **Domain & Security Wiring:**
   - Immediate live URL: `https://<slug>.greenput.com` (covered by existing `*.greenput.com/*` wildcard route).
   - Custom domain (optional): API registers `<domain>`, `www.<domain>`, and `private.<domain>` via Cloudflare for SaaS Custom Hostnames API (DCV TXT/CNAME instructions shown in onboarding UI) and adds the hostname to the shared Turnstile widget via Cloudflare API.
4. **Edge Publish & Rollback:** Compiled manifest + generated `brand.css` written to R2; `TENANT_CONFIG_KV` updated atomically. Rolling back to any prior version is a single pointer flip in D1 + KV (`< 5s` propagation).

---

## 4. HiPowerInc Migration Blueprint & Legacy `apps/<business>` Retirement Path

### 4.1 HiPowerInc (`apps/hipowerinc/www`) Step-by-Step Migration Proof

HiPowerInc is the ideal pilot because `apps/hipowerinc/www/content.json` already exercises every GreenPut tenant capability: light yellow brand requiring a 1px ring (`#ffe600` + `#a39300`), `privateForm: true` (`private.hipowerinc.com/lead-form`), `doubleOptIn: true`, Turnstile, `sms-v1` PEWC consent text, 6 electrical service options, and `dl-leads` service binding.

1. **Phase 1 — Manifest Export & Validation:**
   - Convert `apps/hipowerinc/www/content.json` into a v1 `SiteManifest` (using `LandingPage` for `/`, `LegalProsePage` for `/privacy` & `/terms`, `PasskeyAuthPage` + private `lead-capture-form` for `private.hipowerinc.com/lead-form`).
   - Validate via `pnpm bn-builder validate` and seed into staging `tenant_site_configs` for `slug = 'hipowerinc'`.
2. **Phase 2 — Staging Shadow & Parity Verification:**
   - Serve HiPowerInc from `greenput-tenant` staging at `https://hipowerinc.greenput.com` (or staging preview host) alongside `gp-hipowerinc-staging.greenput.workers.dev`.
   - Automated parity suite verifies:
     - Visual & WCAG 2.2 AA parity (light & dark, 375px & 1280px, `#ffe600` fill + `#a39300` 1px ring, disabled ring opacity 1).
     - Public email double-opt-in signup + Turnstile + `consent_ledger` row written in `dl-leads-staging`.
     - `private.hipowerinc.com/lead-form` WebAuthn passkey gate (verified with virtual WebAuthn `test-owner`), 6 service options, `sms-v1` PEWC consent link, and lead creation in `dl-leads-staging`.
     - `/privacy` and `/terms` inline padding (#436) and CMP preferences modal.
   - CDO visual QA `+1` on staging screenshots.
3. **Phase 3 — Production Cutover & Instant Rollback Plan:**
   - Register `hipowerinc.com`, `www.hipowerinc.com`, and `private.hipowerinc.com` on `greenput-tenant` via Cloudflare for SaaS custom hostnames (keeping `gp-hipowerinc` Worker deployed and warm, routes switched atomically).
   - **Rollback trigger & procedure:** Any 5xx spike, failed synthetic lead/passkey probe, or visual regression → revert custom-domain routes back to `gp-hipowerinc` Worker in `< 2 minutes` (zero D1 data loss because both Workers share `dl-leads`).
4. **Phase 4 — 14-Day Soak & Retirement:**
   - After 14 days of green synthetic probes and zero regressions, delete `gp-hipowerinc` Cloudflare Worker and remove `apps/hipowerinc/www/` (retaining `apps/hipowerinc/pm/` only if PM tracking stays per-domain, or folding pilot tracking under `apps/greenput/pm/`).

### 4.2 Retirement Path for Legacy `apps/<business>` Folders & CI Guard

| Wave | Targets | Action |
|---|---|---|
| **Wave 1 (Pilot Proof)** | `apps/hipowerinc/www` | Migrate to `greenput-tenant` + `@basenative/builder`, verify parity, retire Worker & `www/` folder. |
| **Wave 2 (Guard Lock-In)** | Repo-wide CI (`tools/ci/no-new-business-apps.mjs`) | Wire guard into `tools/ci/guard.sh` blocking any new `apps/<name>` directory not on the frozen platform allowlist. Update `tools/scripts/new-app.mjs` to deprecate folder scaffolding in favour of GreenPut tenant provisioning CLI/API. |
| **Wave 3 (Simple Coming-Soon Domains)** | `boxsized`, `theduganhouse`, `visitnorthwood`, `warrenmd` | Migrate static coming-soon `www/` Workers onto `greenput-tenant` manifests; retire 4 redundant Workers. |
| **Wave 4 (Core Product & Org Domains)** | `basenative`, `duganlabs`, `greenput`, `pendingbusiness`, `t4bs`, `warrendugan` | Keep dedicated platform/product codebases (`apps/basenative-framework`, `apps/greenput-platform`, `t4bs` game, `pendingbusiness` finance app) while optionally moving their public `www` apex pages onto Builder manifests. |

**CI Guard (`tools/ci/no-new-business-apps.mjs`):**
- Maintains a frozen allowlist of existing `apps/*` directories.
- Fails any PR that adds a new directory under `apps/` with:
  `FAIL [no-new-business-apps] New directory apps/<name> is not permitted. Onboard new businesses via GreenPut multi-tenant config + @basenative/builder (see docs/adr/0012-basenative-builder-greenput-multitenant.md).`

---

## 5. 1:1 PM Epic & Card Decomposition (`E17`)

Maps 1:1 to TPM's persisted `groom-52` cards:

| Order | Persisted Card ID | Brief | Lane | Size | Dependencies | Concrete Acceptance Criteria |
|---:|---|---|---|---|---|---|
| 1 | `basenative/T318475` | `F15` | `cao` + `cdo` | M | `E16` (`basenative/T419204`, `basenative/T815629`) | Declarative `SiteManifest` v1 Zod/JSON schema + deterministic SSR compiler in `@basenative/builder` composing strictly from Tier 1–4 BaseNative packages (zero raw HTML/CSS escape hatches, `<= 10 KB` core JS budget); `pnpm bn-builder validate\|preview\|diff` CLI; CI boundary guard proving zero GreenPut imports in BaseNative (ADR 0008). |
| 2 | `greenput/T462819` | `F34` | `cao` | M | `basenative/T318475` | D1 migration `tenant_site_configs` + `tenant_hostnames` (non-breaking on `services/leads` `0001`–`0022`), KV/R2 edge cache with immutable versioning & instant rollback, and `greenput-tenant` Worker host/subdomain routing (`*.greenput.com`, custom apex/`www`/`private.*`, 301 canonicalization, passkey gate on `private.*`); fixture-backed tests green. |
| 3 | `greenput/T591734` | `F35` | `cao` + `cdo` | M | `greenput/T462819` | Zero-monorepo provisioning API + guided onboarding UX (using `@basenative/visual-builder` live preview + `deriveTheme` WCAG/ring validation) wiring `services/leads` tenant, `privacy_inventory`, `consent_ledger`, Turnstile hostname, and Cloudflare for SaaS custom hostname with zero git commits or new `apps/` folders; end-to-end staging test green. |
| 4 | `greenput/T683951` | `F36` | `cao` + `cdo` | M | `greenput/T591734` | Migrate `apps/hipowerinc/www` onto `greenput-tenant` + `@basenative/builder` with verified staging & live parity (visual/WCAG/ring, double-opt-in, Turnstile, `privateForm: true` passkey gate via `test-owner`, `sms-v1` consent ledger), CDO visual QA +1, documented rollback, retire `apps/hipowerinc/www`, and ship `tools/ci/no-new-business-apps.mjs` in `tools/ci/guard.sh`. *(Optional: TPM may split `no-new-business-apps.mjs` into a small `S` card in `greenput/pm` if desired.)* |
