# Doppler convention

Secrets live in one Doppler project, `duganlabs`, and are dropped into the
pipeline only from there. Nobody pastes values into a Cloudflare or GitHub
dashboard, and nobody runs `wrangler secret put` by hand as a step in
shipping a change.

**Hard rule:** no secret may sit on Cloudflare Workers, Pages, GitHub, or a
machine except by coming through `duganlabs`. The only writer of Worker
secrets is `tools/deploy/push-runtime-secrets.sh`. CI fails if a Worker or
Pages project has a secret name that is not in its Doppler config
(`tools/secrets/drift.mjs` and `tools/secrets/manifest.json`).

This is the current model for the DuganLabs monorepo (`DuganLabs/public`).
It supersedes the old per-repo projects (`basenative`, `greenput`,
`pendingbusiness`, `t4bs`, `warrendugan`) and the unsynced-sidecar plan in
ADR 0007.

## Developer plan limits (stay inside these)

Official limits for the free Developer plan
([platform limits](https://docs.doppler.com/docs/platform-limits)):

| Resource | Cap | This project |
|---|---|---|
| Projects | 10 | 1 (`duganlabs`) |
| Environments per project | 4 | 4 (`repository`, `dev`, `stg`, `prd`) |
| Configs per environment | 10 | at most 7 (dev) |
| Config syncs | 5 | 1 (`repository` → `DuganLabs/public`) |
| Service tokens | 50 | 3: `chief-tower-ro` (read, `repository`); `ci-secrets-push-prd-leads` (read, `prd_leads`); `ci-secrets-push-stg-leads` (read, `stg_leads`) |

Config inheritance (a branch or root inheriting another config) and
cross-config / cross-project secret references are Team-or-higher. On
Developer, only same-config `${SECRET}` references work. Shared values
cannot be inherited or referenced across configs without upgrading, so
they are either kept in one config and fetched with the right `-c`, or
copied. Do not add `--inherits`.

A fifth environment named `ci` cannot be added until `repository` is
renamed or removed. The GitHub sync stays on `repository` until that
cutover. GitHub secret *names* must stay the same when the sync is
retargeted (`delete_from_target=false`).

Service tokens are per-config on this plan (service accounts are Team-only),
so one GitHub `DOPPLER_TOKEN` cannot cover every runtime config. There is
per-config read-only service tokens are stored in `duganlabs/repository`
as `DOPPLER_TOKEN_<CONFIG_UPPER>` (today `DOPPLER_TOKEN_PRD_LEADS` and
`DOPPLER_TOKEN_STG_LEADS`) and synced to GitHub Actions. The
`secrets-push` workflow maps `inputs.config` to that secret name. Add
further `prd_*` / `stg_*` tokens the same way as needed; do not set the
GitHub secrets by hand.

## Layout

```
duganlabs
├── repository          # env + root; locked; the only GitHub sync
│                       # CI and deploy credentials, plus the DL_LEADS_*
│                       # and OWNER_* names CI still reads from GitHub
├── dev                 # root; locked; no app secrets
│   ├── dev_gates
│   ├── dev_leads
│   ├── dev_greenput_api
│   ├── dev_greenput_marketing
│   ├── dev_pending_business
│   └── dev_nx          # NX_CLOUD_ACCESS_TOKEN vault only; not monorepo CI
├── stg                 # root; locked; no app secrets
│   ├── stg_gates
│   ├── stg_leads
│   ├── stg_greenput_api
│   ├── stg_greenput_marketing
│   └── stg_pending_business
└── prd                 # root; locked; no app secrets
    ├── prd_gates
    ├── prd_leads
    ├── prd_greenput_api
    ├── prd_greenput_marketing
    └── prd_pending_business
```

| Config | Sync | What it holds (names only) |
|---|---|---|
| `repository` | GitHub Actions on `DuganLabs/public` (the only sync) | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and the rest of the synced CI set. `OWNER_*` and `DL_LEADS_*` remain here until deploy jobs stop reading them from GitHub. `NX_CLOUD_ACCESS_TOKEN` is intentionally unset so Nx stays on included-base billing. |
| `prd_gates` / `stg_gates` / `dev_gates` | None | Shared owner-gate secrets for every `dl-<site>` Worker: `OWNER_AUTH_SECRET`, `OWNER_EMAIL`, `OWNER_EMAILS`, `OWNER_SETUP_TOKEN`. One config per environment (not one per site) so we stay under 10 configs/env. |
| `prd_leads` | None | Worker names `TURNSTILE_SECRETS`, `IP_SALT` (copied from the synced `DL_LEADS_*` names). `LEAD_WEBHOOK_URL` and `LEAD_WEBHOOK_SECRET` (new-lead ping, read by the Worker). |
| `stg_leads` | None | Same Worker names; Turnstile from `DL_LEADS_TURNSTILE_SECRETS_STAGING`. Own `LEAD_WEBHOOK_URL` and `LEAD_WEBHOOK_SECRET`. |
| `prd_greenput_api` | None | `CALLS_APP_ID`, `CALLS_APP_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`. |
| `stg_greenput_api` / `dev_greenput_api` | None | Empty of app secrets on purpose. Do not copy production Stripe or Twilio into staging or dev. |
| `prd_greenput_marketing` / `stg_greenput_marketing` / `dev_greenput_marketing` | None | No secrets needed for mail. Lead alerts go through the Cloudflare Email Sending `send_email` binding (`EMAIL`, no API key), and `EMAIL_FROM` is a plain var in `apps/marketing/wrangler*.toml` (sender on `notify.greenput.com`). `SENDGRID_API_KEY` is an optional fallback only; without the binding and the key a send is logged as failed. |
| `prd_pending_business` | None | `PLAID_CLIENT_ID`, `PLAID_ENV`, `PLAID_SECRET`, `OWNER_EMAIL`. Not `PLAID_CREDENTIALS_KEKS` (see Waiting). |
| `dev_nx` | None | `NX_CLOUD_ACCESS_TOKEN` only, kept out of the synced config. |

The one remaining service token is `chief-tower-ro` on `duganlabs` /
`repository` (read-only, for the Tower). `public` CI does not use a
`DOPPLER_TOKEN`; it reads the GitHub-synced secrets directly.

Root, t4bs-game, and BaseNative `doppler.yaml` files pin `duganlabs` /
`repository`. GreenPut platform pins `duganlabs` / `prd_greenput_api`.
PendingBusiness pins `duganlabs` / `prd_pending_business`.

## Naming

- App-scoped values that still live in the synced `repository` config carry
  an `<APP>_` prefix. They are mapped to the unprefixed name when pushed to
  that app's Worker. Example: Doppler / GitHub `DL_LEADS_TURNSTILE_SECRETS`
  and `DL_LEADS_IP_SALT` become Worker secrets `TURNSTILE_SECRETS` and
  `IP_SALT` (`services/leads/deploy.json`, `services/leads/src/index.js`). Staging
  Turnstile uses `DL_LEADS_TURNSTILE_SECRETS_STAGING`.
- Per-target runtime configs use the Worker name directly (`TURNSTILE_SECRETS`,
  `STRIPE_SECRET_KEY`). No prefix.
- Nobody sets GitHub Actions secrets by hand. The Doppler GitHub integration
  is the only writer for the synced `duganlabs` names.
- Plaid key material never goes into this repo, into CI, or into the synced
  config (`standards/secrets-doppler.md`, `tools/ci/guard.sh`).

## How CI uses it

`ci.yml` deploy jobs receive the synced GitHub secrets and call
`tools/deploy/deploy.sh`. An optional `DOPPLER_TOKEN` path still exists
(`doppler run --`) but is unused on `public`. Worker secrets persist across
deploys; CI deploys code and re-pushes a secret only when the matching env
var is present and non-empty.

Because CI skips a deploy when a site's bundle is unchanged (`standards/ci.md`), a
rotated secret reaches a Worker only on the next deploy. After rotating one, run the
CI workflow with `force_deploy` checked (or use `push-runtime-secrets.sh`).

`tools/secrets/drift.mjs` compares Cloudflare secret *names* to
`tools/secrets/manifest.json` and fails on unexpected names. The
`waiting` list is the allowlist for names that are on a Worker but not yet
in Doppler.

Runtime secrets are pushed with:

```bash
tools/deploy/push-runtime-secrets.sh prd_greenput_api greenput-api
tools/deploy/push-runtime-secrets.sh prd_greenput_api greenput-api --dry-run
```

Values go through a pipe into `wrangler secret bulk` and are never printed.
This is not wired to every CI deploy.

## Waiting (not in Doppler yet)

- `PLAID_CREDENTIALS_KEKS` is only on the `pending-business` Worker. It
  envelope-encrypts Plaid client credentials in D1. It cannot be read back
  from Cloudflare. Do not rotate it without re-wrapping every
  `plaid_credentials` row (`worker/scripts/rewrap-plaid-credentials.mjs`).
  Leave it for the owner.
- `AUTH_PASSWORD` is on `pending-business`. Current repo code does not
  read it. Not deleted automatically; do not generate and push a new value
  onto the live Worker.
- `TURNSTILE_SECRET_KEY` is on `dl-leads-staging` only, as a code fallback
  when `TURNSTILE_SECRETS` is unset. Do not delete until that path is
  removed.
- `TWILIO_FROM_NUMBER` is named in the old `greenput` project but the
  value is empty; it is not on `greenput-api`.
- `ADMIN_SETUP_TOKEN` / `GREENPUT_ADMIN_SETUP_TOKEN` are not in Doppler,
  not in public GitHub secrets, and not on `greenput-api`. The bootstrap
  route stays closed until a value is created in `prd_greenput_api` and
  pushed.
- `NPM_TOKEN` is GitHub-only (npm). Move it into `repository` (synced) if
  it should come through Doppler; it has not been moved in this pass.
- `SENDGRID_API_KEY` and `EMAIL_FROM` are missing third-party keys. They
  are not in `greenput` or any other project. The `greenput-marketing`
  Worker (and `greenput-api`) need both before lead-email alerts go out.
  Put them in `prd_greenput_marketing` (and `prd_greenput_api` if the API
  should send mail), then
  `tools/deploy/push-runtime-secrets.sh prd_greenput_marketing greenput-marketing`.
- `LEAD_WEBHOOK_URL` and `LEAD_WEBHOOK_SECRET` live in `prd_leads` and
  `stg_leads` and are now read by `services/leads/src/index.js`: `addLead()` POSTs
  a non-blocking `lead.created` event (Bearer secret) to the URL for each new,
  non-duplicate row, and does nothing when either is unset. Push both to
  `dl-leads` / `dl-leads-staging` with
  `tools/deploy/push-runtime-secrets.sh prd_leads dl-leads` (and the staging pair),
  or the `secrets-push` workflow (`config=prd_leads`, `worker=dl-leads`).

## Local use

```bash
doppler login   # once per machine
doppler run --  # from the repo root: injects duganlabs/repository
```

For GreenPut runtime secrets (Calls, Stripe, Twilio):

```bash
doppler run --  # from apps/greenput-platform/workspace: injects duganlabs/prd_greenput_api
```

For PendingBusiness Plaid *names* (not the KEK):

```bash
doppler run --  # from apps/pendingbusiness/private/workspace: injects duganlabs/prd_pending_business
```
