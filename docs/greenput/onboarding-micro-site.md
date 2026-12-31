# Onboarding a micro site onto GreenPut (vertical #1: email signup)

New businesses start in [GreenPut Settings → Sites](https://app.greenput.com/settings?tab=sites).
See [the owner guide](../architecture/greenput-sites-editor.md) for current availability, data-only setup, consent and approval gates.

## Historical application migration only

The following scaffold is frozen for new businesses under ADR 0012. Keep the checklist for older application directories.

```
node tools/scripts/new-app.mjs example.com
```

It scaffolds `apps/<name>/` as a GreenPut and BaseNative tenant (content.json tenant contract with the signup on, a
`createTenant` `src/index.js` with the owner `/pm` board, wrangler.toml, deploy.json with production blocked, project.json,
package.json, a seeded `pm/`) and prints the live-steps checklist. It never overwrites a file and does none of the live steps.
The short version is in AGENTS.md, section "New micro-site (GreenPut tenant)".

- `node tools/scripts/new-app.mjs example.com --checklist` reprints the checklist.
- `node tools/scripts/new-app.mjs example.com --preflight` is read-only (no network, writes nothing). It prints each
  repo-checkable step as ok or open and the rest as `manual: <owner>`, and exits 1 while a repo-side step is open. Run it before the go-live PR.
- Go live with one PR that removes `stages.production.blocked` from `apps/<name>/deploy.json`. Until then the Signup synthetic skips the site.

## The eight live steps

`new-app` does none of these; the owners are the ones `--checklist` prints.

| # | Step | Owner |
|---|---|---|
| 1 | Cloudflare zone for the domain in the DuganLabs account (registrar nameservers) | Warren (registrar login), CTO adds the zone |
| 2 | DNS: none by hand; the production deploy attaches the apex, www and private hostnames as Worker custom domains | SEM merges, CTO watches the deploy |
| 3 | Worker route: remove `stages.production.blocked` from `apps/<name>/deploy.json` in the go-live PR | SEM |
| 4 | D1 tenant row (name, slug, domain) in dl-leads and dl-leads-staging | CAO (signup vertical) |
| 5 | Doppler config: OWNER_EMAILS for `dl-<name>` in duganlabs (pushed at deploy; never committed) | CTO (Doppler duganlabs) |
| 6 | Turnstile: add the domain to the widget hostnames (Cloudflare settings change: ask Chief) and to `TURNSTILE_WIDGETS` in `libs/greenput/src/signup.js` | CTO for the widget, CAO for signup.js |
| 7 | Signup: none by hand; `signup.enabled` is on with the sitekey, and the Signup synthetic covers the apex once it is live | CAO (signup vertical) |
| 8 | Brand: add `content.brand`, run `pnpm brand:build <name>`, pass `brandAssets` in `src/index.js` | CAO, CDO review |

## What a tenant is

Every DuganLabs apex is a GreenPut tenant, and every tenant apex runs the email signup vertical:
`form#lead` posting to `/api/lead` with Turnstile and consent, through the `LEADS` service binding into dl-leads.
The form, the intake and the consent copy live in `libs/greenput` and `libs/basenative`; no site carries form code.

A new micro site needs three things and nothing else (`new-app` writes 1 and 2; 3 is a live step):

1. **Tenant entry**: `apps/<name>/content.json` with the page copy plus
   `"signup": { "enabled": true, "turnstileSitekey": "<public sitekey>" }`, and the same key as the
   production `TURNSTILE_SITE_KEY` in `apps/<name>/wrangler.toml`. The Worker is
   `export default createTenant(content)` (or `mountPmBoard({ ..., createSite: createTenant })`).
2. **Domain**: the apex and `www.` routes in `wrangler.toml`; `private.<domain>` is derived.
3. **Turnstile hostname**: add the domain to a widget with room (max 10 hostnames each,
   `infra/cloudflare/turnstile.tf`) and to `TURNSTILE_WIDGETS` in `libs/greenput/src/signup.js`.
   Changing a widget is a Cloudflare settings change: ask Chief.

## What enforces it

- `validateTenant` (`libs/greenput/src/tenant.js`) fails a tenant whose apex lacks a working signup:
  `signup.enabled` missing or false, `form: false`, no sitekey, or a sitekey whose widget does not allow the domain.
  Every app's Nx `check` target runs it (`tools/scripts/check-content.mjs`).
- PR time: `libs/greenput/test/apex-signup.test.mjs` boots all 11 Workers with their production sitekeys and posts a
  no-JS signup through the real dl-leads Worker (D1 and siteverify stubbed): 303 to `/?joined=1`.
- Live: the Signup synthetic (`tools/synthetic/signup-check.mjs`, docs/org/SIGNUP-MONITORING.md) checks every apex
  every 6 hours, and `--config` checks `TURNSTILE_WIDGETS` against the live widgets.

## Pilot lead forms

A tenant with a contractor pilot (hipowerinc) adds `privateForm: true` and a `leadForm`. The pilot form is served only
at `private.<domain>/lead-form` behind the owner login; the apex keeps the plain email signup. dl-leads routes a lead
to a contractor only when it carries pilot fields (phone, service or ZIP), so an apex signup never becomes a billable lead.

## Optional: double opt-in (T21, brief F19)

Off by default. A tenant turns it on with one more contract entry:

```json
"signup": { "enabled": true, "turnstileSitekey": "0x...", "doubleOptIn": { "enabled": true, "ttlDays": 7, "resendMinSeconds": 60, "maxSendsPerAddress": 5 } }
```

Only `enabled` is needed; the others show their defaults and are validated (ttlDays 1..30, resendMinSeconds 30..3600, maxSendsPerAddress 1..10, unknown keys fail). No site carries code for it.

- The apex form posts as before. After Turnstile passes in dl-leads, the signup is stored `pending` and dl-leads returns a signed single-use link token to the site Worker, which mails it through the injected mailer. The browser always gets the same answer ("Check your inbox") for a new, repeat, confirmed or suppressed address.
- `/confirm/<token>` on the site: GET only describes (mail scanners cannot confirm), the button POSTs. Expired and used links offer one "Send a new link" button; resends are limited per address (`resendMinSeconds`, `maxSendsPerAddress`) and per IP.
- A pending address is not a lead: the leads view, CSV, stats and the new-lead webhook only see `confirmed` rows. The leads view shows the count by state. Pilot requests (phone, service or ZIP) never take this path, so pilot routing is untouched.
- A suppressed address never re-enters the flow; an unsubscribed one starts the opt-in again. Request, resend, confirm and expire are written to `consent_events` (site, disclosure version, page URL, hashed IP, user agent, time), a stand-in until the F7 ledger lands.
- Sending: `createTenant(content, assets, { mailer })` takes any object with `async send({ to, subject, text, html })` (see `libs/greenput/src/doi.js`). Until the notify.greenput.com sender (T22) exists the default mailer fails closed: a tenant that enables double opt-in without one shows an error instead of "Check your inbox". Do not enable it on a live tenant before T22.
- The link is signed with `BOOKING_LINK_SECRET` (Doppler duganlabs, the dl-leads secret already in use). The confirmation email copy needs Warren's go on the final consent copy (greenput T31) before launch.


### One-click unsubscribe, suppression, bounces (T23, brief F21)

Part of the same opt-in (`signup.doubleOptIn`; extra key `unsubscribeTtlDays`, 30..365, default 90, how long each mail's unsubscribe link works). No site carries code for it.

- Every mail on the double opt-in path carries a one-click link and the RFC 8058 headers `List-Unsubscribe: <https://<domain>/unsubscribe/<token>>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. A POST with `List-Unsubscribe=One-Click` unsubscribes at once and returns 200 with no page and no login. A GET (link scanners, the footer link) only shows a one-button confirm page; the button POSTs and lands on "You're unsubscribed from <site>" with a Resubscribe button and a privacy link. Those pages have no scripts, images or third parties.
- Unsubscribe is per site and immediate. Resubscribe runs the full double opt-in again (never a silent re-add) and is throttled. A suppressed address gets the same "Check your inbox" and no mail.
- Consent (v2, migration 0008): the checkbox carries the complete consent statement; the verification email is a 6-digit code (15 minutes, 5 tries, entered at `/verify`) with the link as a fallback. Every submit, confirmation, unsubscribe and suppression is an append-only `consent_events` row (ADR 0008, "Consent records and retention").
- Global suppression (`suppressions`, migration 0007): hard bounces, complaints and 3 repeated soft bounces suppress an address on every site. It is keyed by a salted SHA-256 (`SUPPRESSION_SALT`, optional; the default is stable), so it survives an erasure request. It is checked when a token is minted and again by the site Worker right before every send (`guardMailer`, fail closed); a failed check sends nothing.
- Bounce and complaint intake is inert: `reportMailEvent` (libs/greenput) normalizes provider events and posts them to dl-leads `/mail-event`, which answers 404 until a `MAIL_EVENTS_SECRET` exists in Doppler (set when the T22 sender is wired). Nothing calls it yet.
- Ledger: `unsubscribe` and `suppress` events join request, resend, confirm and expire in `consent_events`. The audit log (F11) and the preferences-center link (F14) do not exist yet.
- The owner leads view shows counts by state and the suppression list by reason.

## Sending mail (T22, inert until configured)

`libs/greenput/src/mailer.js` is the real mailer: a Cloudflare Email Sending `send_email` binding. `createTenant` picks it per request with `envMailer(env, siteName)`; unless **all** of these exist on the Worker it returns the fail-closed `noopMailer`, so nothing sends and signup shows an error rather than "Check your inbox":

- the binding `EMAIL` (`[[send_email]] name = "EMAIL"`, a wrangler change that needs Workers Paid),
- `EMAIL_FROM`, an address on a domain onboarded to Email Sending (for example `hello@notify.greenput.com`),
- `MAIL_SENDING = "on"`.

The binding is declared in apps/greenput/wrangler.toml (restricted to the notify.greenput.com sender, production only; staging has none and cannot send). EMAIL_FROM and MAIL_SENDING reach the Worker only from Doppler duganlabs/repository through the deploy (apps/greenput/deploy.json secrets), never from a [vars] block or the dashboard. Setting MAIL_SENDING to anything but on stops all sending. Double opt-in is still off on every tenant, so no signup sends mail yet, and confirmation mail carries no postal address until the F20 footer choice is made. No API key is used. Messages need a text and an html part; recipient, subject and headers are checked for control characters; errors carry only a code, never an address or body. Bounce and complaint events reach `reportMailEvent` once `MAIL_EVENTS_SECRET` is set on dl-leads (T23).

## Zero-monorepo multi-tenant onboarding (Epic E17, ADR 0012)

New GreenPut businesses are onboarded as **data** with zero git commits, zero monorepo PRs, and zero new `apps/<business>/` folders (the legacy `new-app.mjs` scaffold is frozen for new businesses):

1. **Schema & Storage (`services/leads/migrations/0023_tenant_site_configs.sql`):**
   - `tenant_site_configs` stores immutable, versioned `SiteManifest` JSON records (`status`: `draft` | `published` | `archived`) with a deterministic SHA-256 ETag for instant rollback.
   - `tenant_hostnames` maps lowercased hostnames (`public_apex`, `public_www`, `private_owner`, `subdomain`) to `tenant_id` without modifying migrations `0001`–`0022`.
2. **Provisioning (`libs/greenput/src/onboarding.js`):**
   - `provisionTenantBusiness(store, input)` computes live BaseNative brand tokens (`emitBrandTokens`), converts content to a validated `schemaVersion: 1` `SiteManifest` (`contentToSiteManifest`), publishes v1 to the store, and registers `<slug>.greenput.com` plus optional apex/`www.`/`private.` hostnames.
   - `renderOnboardingAdminPage(brand, previewTokens, state)` renders the BaseNative `AdminConsolePage` preview (auto-ring and WCAG 2.2 AA status, zero custom CSS, zero raw hexes, zero inline styles).
3. **Multi-tenant Routing (`libs/greenput/src/tenant-config.js`):**
   - `createMultiTenantRouter({ store, renderHooks })` resolves the request hostname, canonicalizes `<slug>.greenput.com` with `301` to the custom apex once `customDomainActive` is true, renders via BaseNative `renderSitePage()`, sets `x-greenput-tenant` and `etag`, and supports `If-None-Match` → `304`.
4. **Multi-tenant Worker & 11-domain seed (Epic E19, PR `#512`):**
   - `services/tenant-site/` is the root-workspace Cloudflare Worker serving manifest-backed tenants through BaseNative `renderSitePage()` with full lead-form, Turnstile, Consent Mode v2, `Sec-GPC: 1`, and `private.*` passkey gate parity (`env.DB` D1 or `env.LEADS` service binding fallback).
   - `tools/greenput/seed-all-domains.mjs` (`--check` / `--sql`) validates all 11 domains and emits deterministic, idempotent D1 seed SQL for 11 tenants, 11 configs, and 43 hostnames.
5. **Retirement path for bespoke `apps/<business>` folders:**
   - Migrate tenants in two owner-approved waves: **Wave 1 (`greenput/T920103`)** (`hipowerinc`, `boxsized`, `theduganhouse`, `visitnorthwood`, `warrenmd`) and **Wave 2 (`greenput/T920104`)** (`warrendugan`, `duganlabs`, `pendingbusiness`, `t4bs`, `basenative`, `greenput`, plus `apps/duganlabs-private`).
   - Verify visual/WCAG/brand parity and routing in staging, switch custom-domain routes atomically onto `services/tenant-site/` (keeping legacy Workers warm for `< 2 min` rollback), run green synthetic probes, then delete the legacy Workers and `apps/<business>/www/` folders and tighten `tools/ci/no-new-business-apps.mjs` to platform workspaces only.
