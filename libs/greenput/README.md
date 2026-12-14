# libs/greenput

`@duganlabs/greenput` (Nx project `greenput-kit`, tag `scope:greenput`): GreenPut tenant hosting for every DuganLabs site (ADR 0008, duganlabs F30).

- `src/tenant.js`: tenant contract (`validateTenant`, `assertTenant`, `describeTenant`) plus `createTenant(content, brandAssets, options)`, the tenant Worker on BaseNative `createSite` with lead intake, consent, booking, billing, subscribe, leads view and dl-leads passkey storage (`src/site.js`, `src/leads-store.js`). Every `apps/*/content.json` must pass it.
- `src/footer.js`: the footer credit on all 11 sites, "Built on BaseNative, Grown on GreenPut", rendered with BaseNative's `creditLine`.
- Lead flows, consent, email subscribe, booking and billing move here from `libs/coming-soon` in P3.

Builds on `@duganlabs/basenative` only. BaseNative never imports this library (enforced by `nx run basenative-kit:check`); missing UI pieces go into BaseNative first.
