# DuganLabs platform delivery matrix

## Ground truth and milestones

This inventory covers the shared tenant Worker as of main `8504ff4`. [The seed registry](../../tools/greenput/seed-all-domains.mjs) reads one `content.json` per slug under [tenants](../../services/tenant-site/tenants). The [Worker](../../services/tenant-site/src/index.js) resolves configured hostnames and published site manifests. [BaseNative](../../libs/basenative/src/builder.js) renders those manifests. Updating a seed file alone does not change the published revision.

The intended public experience is a branded coming-soon page. Waitlist consent grants no product role. Each product requires its own invitation and current authorization. The owner route remains independent. This inventory records the rollout dependencies. It does not certify product access.

| Domain | Owner path on the private subdomain | Product boundary and follow-up review |
| --- | --- | --- |
| basenative.com | `/` | The docs upstream serves the private docs mount. Review developer invitations and interactive documentation separately. |
| boxsized.com | `/` | Shared owner hub. Verify editorial approval, preview and rollback before publication. |
| duganlabs.com | `/` | The portfolio and scorecard precede the preserved private upstream. Verify owner-only reporting. |
| greenput.com | `/` | The private site mount uses the marketing upstream. Platform administration has a separate API session. Review the business and customer portals independently of site publication. |
| hipowerinc.com | `/` | Shared hub. Review the merchant service, pricing, qualification and booking journey in an isolated workspace. |
| pendingbusiness.com | `/owner` | The product keeps the private root. Verify membership and the application binding separately from the owner mount. |
| t4bs.com | `/owner` | The game keeps the private root. Review player invitations, moderation and operator access separately. |
| theduganhouse.com | `/` | Shared hub. Verify household membership and private record ownership. |
| visitnorthwood.com | `/` | Shared hub. Review scoped directory claims and editorial publication. |
| warrendugan.com | `/` | The private site keeps its upstream. Review author and publishing rights. |
| warrenmd.com | `/` | Shared hub. Verify archive source attribution and publishing rights. |

## Runtime and isolation

The [route configuration](../../services/tenant-site/wrangler.toml) and [private handlers](../../services/tenant-site/src/private-hosts.js) are authoritative for this Worker. The production name is `gp-tenant-site`. `DB` resolves tenant data, `LEADS` routes to `dl-leads`, and `EMAIL` provides delivery. Preserve `UPSTREAM_DUGANLABS` → `duganlabs-private`, `UPSTREAM_WARRENDUGAN` → `warrendugan-private`, `UPSTREAM_GREENPUT` → `greenput-marketing`, `APP_PENDINGBUSINESS` → `pending-business` and `GAME_DB` → `tabs-db`. The BaseNative docs origin is an HTTP upstream. Changes to the shared Worker cannot update the separate GreenPut Pages bundle or API.

[Staging](../../services/tenant-site/deploy.json) has its own `dl-leads-staging` database. It lacks the production service bindings, game database and delivery binding. Keep this preview public-page-only. Test missing dependencies with synthetic data in isolation. Do not substitute production resources or infer private-route acceptance from a public probe.

## Milestone reviews

| Milestone | Evidence to review before advancing |
| --- | --- |
| 1. Inventory | Compare all eleven seeds, host mappings, upstreams and missing stage bindings against the Worker sources above. |
| 2. BaseNative | Check shared component reuse, keyboard operation, responsive layout and both themes in the [design system](../design-system/README.md). |
| 3. GreenPut tenancy | Trace identity, invitation, revocation, immutable publication and rollback through [site rendering](../../libs/greenput/src/site.js) and the [platform](../../apps/greenput-platform/workspace/apps/platform/src/main.ts). |
| 4. Product journeys | Test each row with the correct owner, member and unauthenticated roles. Verify private administration separately from product access. |
| 5. Portfolio | Review the affected journeys, performance, cost, isolation and recovery before portfolio acceptance. Record each rollout decision independently. |
| 6. Commercial validation and Experience Intelligence | Require a completed merchant journey and a separately consented, measured learning loop before claiming either outcome. |

## Review and promotion

1. CAO compares the seed registry, published host and private handler with the inventory. Review the shared Worker changes independently of downstream portal and API changes.
2. SEM checks the exact candidate for the affected roles and routes, the compiled browser experience and the rollback version. [PR 566](https://github.com/DuganLabs/public/pull/566) separated verified artifact promotion from seeding. [PR 568](https://github.com/DuganLabs/public/pull/568) added public route checks and rollback validation.
3. CTO compares active version and bindings with the reviewed target. Only a separately authorized promotion changes traffic. Check the public apexes, aliases, legal pages and private entry points. Roll back the affected artifact on failed acceptance. [PR 571](https://github.com/DuganLabs/public/pull/571) provides the legal page checks and [its release](https://github.com/DuganLabs/public/actions/runs/52330529876) provides a Worker receipt.
4. SEM independently verifies the invited journey and separate owner access with authorized synthetic roles and compiled artifacts for the exact release. Check desktop and mobile in both themes, and record limitations for physical devices, assistive technology and production-only identity paths. Owner feedback is optional. Retain separate approval and proof for live identity, provider delivery and production changes.

Keep cross-portfolio acceptance open until the common journeys and each applicable product journey are independently verified.

## T4BS synthetic invitation and player removal

The verified invitation, invite-only game and reviewed player-membership removal implementation merged in [PR 594](https://github.com/DuganLabs/public/pull/594). [Tenant experience evidence](../greenput/tenant-experiences.md) records the exact SQLite and compiled browser acceptance, preserved owner passkey RP, live member check and isolation. This is source-level completion for T940305 and T940206, not permission to enable the play host or use existing production passkeys, data, or routes. The deployed game and public coming-soon site remain unchanged; broader rollout and player history are separate scopes.
