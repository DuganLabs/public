# libs/greenput

`@duganlabs/greenput` (Nx project `greenput-kit`, tag `scope:greenput`): GreenPut tenant hosting for every DuganLabs site (ADR 0008, duganlabs F30).

- `src/tenant.js`: tenant contract (`validateTenant`, `assertTenant`, `describeTenant`) plus `createTenant(content, brandAssets, options)`, the tenant Worker on BaseNative `createSite` with lead intake, consent, booking, billing, subscribe, leads view and dl-leads passkey storage (`src/site.js`, `src/leads-store.js`). Every `apps/*/content.json` must pass it.
- `src/footer.js`: the footer on all sites except the greenput.com apex: the "Built on BaseNative, Grown on GreenPut" badge (`footerBadge(domain)`, UTM-tagged, handed to BaseNative as data). `footerCredit()` / `CREDIT_TEXT` ("Built on BaseNative, Grown on GreenPut") remain for the apex and tools.
- Lead flows, consent, email subscribe, booking and billing live here (moved from the retired coming-soon kit in ADR 0008 P3). The 11-site parity snapshots and the brand, gate and site guard tests run from `test/`.

Builds on `@duganlabs/basenative` only. BaseNative never imports this library (enforced by `nx run basenative-kit:check`); missing UI pieces go into BaseNative first.
