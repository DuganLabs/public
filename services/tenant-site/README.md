# `services/tenant-site` — GreenPut Multi-Tenant Site Worker

Root-workspace Cloudflare Worker serving GreenPut tenant sites from D1 `tenant_site_configs` + `tenant_hostnames` (migration `0023_tenant_site_configs.sql`) through the pure BaseNative declarative builder (`libs/basenative/src/builder.js`), adhering to ADR 0008, ADR 0011, and ADR 0012.

## Local browser testing

Use Node from `.nvmrc` and pnpm from the root `package.json`. Run these from
the root of each checkout. The first command needs a populated pnpm store
and generates the PM modules and repository index. No nested install is needed.

```sh
pnpm install --offline --frozen-lockfile
node services/tenant-site/test/local/cli.mjs
```

The [Codex local environment](../../.codex/environments/environment.toml)
provides a **Start local tenant** action after the checkout is set up. No login, environment file,
cloud account, hosts-file edit or port selection is needed.

1. Open the printed URL in Chrome or Chromium. Each start gets an OS-assigned
   loopback port and fresh hostname suffix. Keep the full `.<id>.localhost:<port>`
   when changing the tenant prefix. Only the 43 hosts in the checked-in catalog
   are mapped. Try `www.greenput.com` with `/privacy?view=1` to see a local
   redirect to the apex, or `boxsized.greenput.com` to test an alias.
2. Open the printed private editor at `/__local/rows`. This local-only page sets
   a synthetic owner cookie for that host. Use a made-up label such as
   `Sample visit`, create a row, and choose **View owner leads**. Search for it
   or export CSV. Return to the editor to change the label or delete the row.
   Reload Leads to see the result. Product Leads remains read-only.
3. Try the same editor on another private host. For `private.t4bs.com` and
   `private.pendingbusiness.com`, the owner list lives at `/owner/leads`.
   To see the signed-out gate, visit the list before opening the editor or
   sign out. Never enter real contact information or credentials.
4. Stop just this terminal's process with Ctrl+C. Restart to keep edits and
   refresh the tenant manifests. Open the newly printed URLs.

The first start seeds one confirmed `synthetic+<slug>@example.com` lead per
site. The ignored `services/tenant-site/.wrangler/tenant-local/leads.sqlite`
belongs to this checkout. While it is open, a second start, seed or reset in
the same worktree fails. With the server stopped, use

| Command | Effect on this worktree |
| --- | --- |
| `node services/tenant-site/test/local/cli.mjs seed` | Restore missing samples and keep edits and additional rows. |
| `node services/tenant-site/test/local/cli.mjs reset` | Delete only marked local fixture rows and restore the eleven samples. |
| `node --test services/tenant-site/test/local-replica-browser.mjs` | Run Playwright against two disposable databases. Uses installed Playwright Chromium or Google Chrome. Also safe while the local server is running. |

### What the replica covers

The adapter dispatches in-memory HTTPS requests to the tenant Worker source.
SQLite runs the Leads migrations behind the test D1 adapter. The catalog is
rebuilt in memory, and the real Leads handler serves list, search, counts and
CSV reads. The browser test blocks requests outside its local origins.

Only the editor and `/api/lead` accept same-origin URL-encoded POSTs. For
example, on the local GreenPut apex, post `email=synthetic%2Bdemo%40example.com&consent=yes`
with `Accept: application/json`. The mock binding stores a confirmed test row
immediately. It accepts only `synthetic+<letters-digits-or-hyphens>@example.com`.
It skips Turnstile, double opt-in, delivery, routing and billing. Outbound
Worker fetch is disabled. Other services, private apps and writes can return
errors. Browser links, redirects and CSP are adapted for loopback.

Real edge routing, TLS, Access, passkeys, D1 semantics and service bindings
need a separately authorized staging environment with dedicated test hosts,
isolated databases, test identities and non-delivering provider substitutes.
Do not point this harness at deployed Workers or shared preview data.

## Why this lives in `services/`
`services/*` is already part of the root `pnpm-workspace.yaml`, so this Worker depends directly on `@duganlabs/basenative` (`workspace:*`) and `@duganlabs/greenput` (`workspace:*`) with zero nested-workspace hacks and zero new `apps/<business>` folders.

`apps/greenput-platform/workspace/apps/tenant-site` remains untouched until the platform convergence epic lands.

## Bindings Required for Wave 1 (`T920103`)
`wrangler.toml` and `deploy.json` are protected paths and are intentionally **not** included in this PR. For Wave 1 deployment (`T920103`), create `services/tenant-site/wrangler.toml` with:

```toml
name = "gp-tenant-site"
main = "src/index.js"
compatibility_date = "2026-12-20"
observability = { enabled = true, traces = { enabled = true } }

# Option 1 (recommended): service binding to dl-leads (keeps D1 single-writer)
[[services]]
binding = "LEADS"
service = "dl-leads"

# Option 2 (direct read): bind dl-leads D1 database read-only
# [[d1_databases]]
# binding = "DB"
# database_name = "dl-leads"
# database_id = "18f13f55-ba7d-4323-ac39-0b67e5703d79"

[vars]
TURNSTILE_SITE_KEY = "<widget-sitekey>"
# ACCESS_TEAM_DOMAIN / ACCESS_AUD / OWNER_EMAILS (secret via Doppler)
```

Also add `services/tenant-site/deploy.json` and update `services/tenant-site/project.json`'s `build` target to invoke `node tools/deploy/build-worker.mjs tenant-site`.

## Seeding & Live Cutover Waves (`E19`)
- **Validate all 11 domain manifests:** `node tools/greenput/seed-all-domains.mjs --check` (also runs in `tools/ci/guard.sh` check #16 when workspace deps are installed).
- **Emit deterministic idempotent D1 seed SQL (11 tenants, 11 configs, 43 hostnames):** `node tools/greenput/seed-all-domains.mjs --sql`.
- **Owner-gated cutover cards:**
  - Wave 1 (`greenput/T920103`): `hipowerinc`, `boxsized`, `theduganhouse`, `visitnorthwood`, `warrenmd` + delete their `www` folders.
  - Wave 2 (`greenput/T920104`): `warrendugan`, `duganlabs`, `pendingbusiness`, `t4bs`, `basenative`, `greenput` + retire `apps/duganlabs-private` and tighten `tools/ci/no-new-business-apps.mjs`.

## Runtime Architecture
- **Hostname lookup:** `createD1TenantConfigStore(env.DB)` queries `tenant_hostnames` + `tenants` + published `tenant_site_configs` (`status = 'published'`, highest `version`). If `env.DB` is absent, falls back to `createLeadsBindingConfigStore(env.LEADS)` (`GET https://leads.internal/tenant-config?hostname=<host>`).
- **Rendering:** 100% BaseNative Builder (`renderSitePage`) with per-request CSP nonces (`htmlHeaders(nonce, { allowTurnstile })`).
- **Lead Intake:** `POST /api/lead` forwards through `@duganlabs/greenput/site`'s `submitLead()` to `env.LEADS` (`https://leads.internal/lead`), preserving Turnstile verification, consent ledger versioning, and GPC / CMP sale-share opt-out flags.
- **Consent Mode v2 & CMP:** Public HTML responses pass through `injectLoaderIntoResponse()` (`@duganlabs/greenput/loader`), emitting `gtag("consent","default",...)` (honouring `Sec-GPC: 1`) and the shared CMP markup.
- **Private Owner Hosts:** `private.*` hosts (`role = 'private_owner'`) serve `/login` with BaseNative `PasskeyAuthPage` and gate `/app`, `/app/*`, `/lead-form`, `/leads`, `/leads.csv`, and `POST /api/lead` behind `requireOwner()` from `@duganlabs/basenative/auth/access`.
- **Canonicalization:** `<slug>.greenput.com` (`role = 'subdomain'`) 301-redirects `GET`/`HEAD` requests to `https://<apex>` once `customDomainActive` is true (`POST /api/lead` is never redirected).

## Studio domains and environments

`/operations/routes` is a read-only view in the existing DuganLabs Studio. It
uses the existing canonical admin host, primary-owner session, and
`STUDIO_OPERATIONS_ENABLED` gate. Registry hostnames, role policy and route
purposes are intent only. Production, staging, preview, local and QA each show
coverage independently.

An optional `STUDIO_USAGE` observation under `studio-route-evidence/v1` can
supply dated evidence. The JSON value is
`{ "schema": "duganlabs.studio-route-evidence/v1", "rows": [...] }`;
metadata must contain UTC `capturedAt`. A row uses `siteId`, `hostname`,
`environment`, `path`, `status` and UTC `observedAt`. Host and site must match
the canonical registry; accepted path patterns are `/`, `/*`, `/owner` and
`/owner/*`. Status is `edge-mapped`, `http-verified` (concrete paths only), or
`not-exactly-mapped` (a recorded exact-mapping check, not proof of an outage).
Missing coverage is unknown; rows older than 24 hours are stale. Dated edge
evidence is not an HTTP, authorization, environment isolation, or health proof.

This view does not publish observations, call providers or link to unverified
hosts. A future reviewed collector can use the canonical factory inventory to
produce redacted topology evidence and attach independent HTTP receipts.
Noncanonical deployments and application route catalogs are outside this first
slice; don't copy raw provider data, identifiers, credentials, or private
system records into the snapshot.
