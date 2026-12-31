# GreenPut site routing audit

**Observed 2026-12-30.** All eleven product apexes answered publicly. No
portfolio site had a verified edit, preview, publish and restore journey
from `app.greenput.com`. The shared site Worker and the GreenPut business
portal use different records and authentication paths. A workspace slug
cannot establish who may publish a site.

See [site management and staged activation](greenput-site-management.md)
for the corrective implementation, operator checks and rollback order.

The audit compared read-only Cloudflare zone, DNS, route, deployment,
binding, Pages and D1 metadata with unsigned HTTP responses and the linked
source. HTTP results below are point-in-time checks without a signed-in
session. A successful HEAD request can reach a sign-in page or the app
shell. It cannot verify the rendered tab, private data access or a write.
No permissions, data, routes or deployments changed during these checks.

## Production routing

The [experience registry](../../libs/greenput/src/experiences.js) describes
**73 intended hosts**. The [site catalog](../../services/leads/migrations/0023_tenant_site_configs.sql)
contains **43 hosts** across eleven active zones. Each site has an apex,
`www` and `private` entry. Ten also have a named GreenPut alias. Each had
one published configuration. All catalog SSL fields read active. Those
fields alone cannot verify DNS, certificate issuance or which application
answers a request.

The deployed [shared Worker](../../services/tenant-site/wrangler.toml)
matched its route declarations. One production version of `gp-tenant-site`
received 100% of its traffic. The deployment prefixes observed for
`gp-tenant-site`, `greenput-api` and `greenput-tenant` were `df5090dd`,
`d1d0149a` and `1a7baa73`, respectively. The site Worker reads
`dl-leads` through `DB`, uses the
`LEADS` service for lead and passkey operations and retains `GAME_DB`,
three upstream services and `APP_PENDINGBUSINESS`.

- Five zones use Worker custom domains on all three hosts, for 15 bindings.
- Six use 20 zone routes. Two split the private product root from the
  exact `/owner` and `/owner/*` paths. Ten more routes name the aliases.
- All eleven apex HEAD requests returned 200. All eleven `www` hosts and
  all ten aliases returned 301 to their corresponding public apex. Draft
  previews use separate protected paths.

In the table, **Hub** means `private.<domain>/` and `/publish` both returned
302 to `/login`. **Split** means the private root returned 200 and
`/owner/publish` returned 404. The product column describes the
[source dispatch](../../services/tenant-site/src/private-hosts.js) behind
those entry points. The audit did not open any protected product.

| Product apex | Shared Worker binding | Alias on greenput.com | Private entry | Product and configuration boundary |
| --- | --- | --- | --- | --- |
| basenative.com | Zone routes | basenative.greenput.com | Hub | `/docs` and `/site` proxy the BaseNative docs Pages origin. Framework components and examples ship separately. |
| boxsized.com | Custom domains | boxsized.greenput.com | Hub | Editorial site. Article publication requires a separate release decision. |
| duganlabs.com | Zone routes | duganlabs.greenput.com | Hub | Portfolio boards and scorecard precede the `duganlabs-private` legacy upstream. |
| greenput.com | Zone routes | None | Hub | `/site` uses `greenput-marketing`. `/admin` is the platform console. The business app is a separate Pages build. |
| hipowerinc.com | Custom domains | hipowerinc.greenput.com | Hub | Private lead form and merchant services retain their own access checks. |
| pendingbusiness.com | Zone routes | pendingbusiness.greenput.com | Split | [pending-business](../../apps/pendingbusiness/private/workspace/worker/wrangler.toml) serves the private product outside the owner mount. Treasury access stays separate. |
| t4bs.com | Zone routes | t4bs.greenput.com | Split | [t4bs Pages](../../apps/t4bs/private/wrangler.toml) serves the game outside the owner mount. Player access stays separate. |
| theduganhouse.com | Custom domains | theduganhouse.greenput.com | Hub | A [household gate](../../services/tenant-site/src/household-public.js) restricts the public surface after launch. Household records remain private. |
| visitnorthwood.com | Custom domains | visitnorthwood.greenput.com | Hub | Editorial content, events and reviewed listing claims have separate controls. |
| warrendugan.com | Zone routes | warrendugan.greenput.com | Hub | Portfolio, articles and inquiries coexist with `warrendugan-private` on `/site`. |
| warrenmd.com | Custom domains | warrenmd.greenput.com | Hub | Archive material requires its own rights review before publication. |

Pages still listed `greenput` on apex and `www`, and `basenative` and
`t4bs` on apex, `www` and `private`. These custom-domain attachments overlap
Worker routes. The [shared dispatcher](../../services/tenant-site/src/index.js)
normally redirects apex `/app` to the product's private hub, including the
two `/owner` mounts. That path differs from the GreenPut business portal.

## The other 30 hosts

The registry defines `admin.<domain>` and `account.<domain>` for all eleven
products. None of these 22 had exact DNS records or Worker routes. The
GreenPut wildcard can still answer a request there. The other eight
registry hosts and their purposes follow.

| Host or route | Observed destination or source status |
| --- | --- |
| `app.greenput.com` | Pages project `greenput-app`. The proxied [wildcard Worker](../../apps/greenput-platform/workspace/apps/tenant-site/src/index.ts) forwards the reserved app origin to Pages. HEAD returned 200 for `/`, `/settings?tab=sites` and `/settings?tab=branding`. |
| `api.greenput.com` | Exact route and custom domain on `greenput-api`. Unsigned `/api/branding` returned 401. [Workspace branding](../../apps/greenput-platform/workspace/apps/api/src/routes/branding.ts) uses the `greenput` store. |
| `demo.greenput.com` | Custom domain on `greenput-tenant`, root 200. The [wildcard](../../apps/greenput-platform/workspace/apps/tenant-site/wrangler.toml) serves workspace micro-sites from `greenput`. Named aliases have their own routes above. |
| `brand.greenput.com` | Exact route and custom domain on `greenput-brand`. Root 404 does not test individual asset URLs. |
| `docs.basenative.com` | [Opt-in documentation handler](../../services/tenant-site/src/documentation-host.js). Separate from the private docs proxy. |
| `app.pendingbusiness.com` | [Treasury handoff](../../services/tenant-site/src/pendingbusiness-access.js) in source. The observed product entry is the private root. |
| `play.t4bs.com` | [Invited player paths](../../services/tenant-site/src/registration-routes.js) in source. The observed game entry is the private root. |
| `app.theduganhouse.com` | [Household application](../../services/tenant-site/src/private-application.js) requires a dedicated opt-in and role. |

The last four have no route in the shared Worker configuration. Their
application availability remains unverified. Registry intent alone does
not justify enabling any of these hosts.

## Owner tooling and publication

- [Platform administration](../../libs/greenput/src/admin.js) at
  `private.greenput.com/admin` redirected to login. Its site directory
  links to private hubs. The business portal and platform administration
  use separate sessions.
- [Studio](../../services/tenant-site/src/studio-routes.js) expects
  `admin.duganlabs.com/operations` and `/operations/routes`. That host did
  not resolve. `admin.greenput.com/workspaces` returned 404. Production
  lacked `STUDIO_OPERATIONS_ENABLED` and `GREENPUT_OWNER_ID`. The
  [directory](../../services/tenant-site/src/studio.js) falls back to
  project boards without a verified editor. [Provisioning](../../libs/greenput/src/preparation.js)
  uses `admin.greenput.com/provision` and a private `/preview/provision/`
  path for proposed businesses.
- The [BaseNative renderer](../../libs/basenative/src/builder.js) renders
  validated manifests. The [framework builder](../../apps/basenative-framework/workspace/packages/builder/README.md)
  generates templates. Neither grants authority. The [revision editor](../../services/tenant-site/src/publication.js)
  uses `/publish` and `/preview` under the site's private mount. Preserve
  each domain's passkey and check [publication authority](../../services/tenant-site/src/publication-access.js)
  against the exact site for each operation.
- Production lacked both legacy single-site settings,
  `TENANT_PUBLICATION_SITE` and `TENANT_LAUNCH_SITE`, and the
  [0028 approval column](../../services/leads/migrations/0028_tenant_publication_approval.sql).
  All eleven were marked coming soon with null signup, draft and marketing
  pointers. The [0024 revision model](../../services/leads/migrations/0024_tenant_publication.sql)
  pins the initial signup on first edit. Publication and rollback can select
  a marketing revision while the signup remains visible until approved launch.

## Environments and remaining proof

| Environment | Evidence and limitation |
| --- | --- |
| Public site staging | `gp-tenant-site-staging.greenput.workers.dev/healthz` returned 200. Only `dl-leads-staging` was bound. Same 43 catalog hosts and one published config per site, but 0024 was absent. [Public preview](../../services/tenant-site/deploy.json) permits GET/HEAD on `/`, `/privacy` and `/terms` with `?host=<public-host>`. It cannot exercise owner operations. |
| Business platform staging | `greenput-app-staging`, `greenput-admin-staging` and `greenput-staging` had Pages provider hostnames only. App HEAD returned 200. `greenput-api-staging`, `greenput-tenant-staging` and `greenput-marketing-staging` were active on `workers.dev` with `greenput-staging` D1. |
| Legacy and game staging | Staging is blocked for [DuganLabs](../../apps/duganlabs/private/deploy.json), [WarrenDugan](../../apps/warrendugan/private/deploy.json) and [T4BS](../../apps/t4bs/private/deploy.json). Game branches share the production database. |
| Preview, local and QA | No regular preview Workers appeared in the deployment inventory. [Preview scripts](../../apps/greenput-platform/workspace/scripts/preview/setup.sh) and local tests do not establish an isolated hosted environment. See the [role rehearsal](isolated-host-role-proof.md) for the separate synthetic checks. |

The [API selector](../../apps/greenput-platform/workspace/libs/basenative/fetch/src/api-base.ts)
directs `greenput-app-staging.pages.dev` to the staging Worker. The
[app policy](../../apps/greenput-platform/workspace/apps/platform/public/_headers)
omits that API from `connect-src`. [CORS](../../apps/greenput-platform/workspace/apps/api/src/middleware/auth.ts)
and [passkey origins](../../apps/greenput-platform/workspace/apps/api/src/routes/webauthn.ts)
also omit the bare staging Pages hostname.

Before claiming a working portfolio, verify the selected deployment,
route and bindings, then exercise an authorized owner and a denied user
from the app through two independent site revisions. Verify public output
and rollback separately from authorization and launch. Keep provider and
private records out of the [factory inventory](factory-tenant-inventory.md).
