# Onboarding a micro site onto GreenPut (vertical #1: email signup)

Every DuganLabs apex is a GreenPut tenant, and every tenant apex runs the email signup vertical:
`form#lead` posting to `/api/lead` with Turnstile and consent, through the `LEADS` service binding into dl-leads.
The form, the intake and the consent copy live in `libs/greenput` and `libs/basenative`; no site carries form code.

A new micro site needs three things and nothing else:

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
