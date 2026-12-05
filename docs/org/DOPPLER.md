# Doppler convention

Secrets live in Doppler and are dropped into the pipeline where they are
needed. Nobody pastes values into a dashboard or runs `wrangler secret put`
by hand as a step in shipping a change.

This document is the current model for the DuganLabs monorepo
(`DuganLabs/public`). It supersedes the old per-repo `DOPPLER_TOKEN` layout
and matches ADR 0007, with the GreenPut and Plaid notes below.

## Projects and configs

| Doppler project / config | Sync | What it holds |
|---|---|---|
| `duganlabs` / `repository` | GitHub Actions on `DuganLabs/public` (the only sync) | CI and deploy credentials (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and the rest of the synced set). Owner-login secrets (`OWNER_EMAILS`, `OWNER_AUTH_SECRET`, `OWNER_SETUP_TOKEN`). Leads secrets under the `DL_LEADS_*` prefix. |
| `greenput` / `repository` | **None** (unsynced runtime store) | GreenPut Worker runtime secrets: Calls, Stripe, and Twilio. Local secret-push scripts in `apps/greenput-platform` pin this config via that app's `doppler.yaml`. CI deploys GreenPut *code* with the synced `duganlabs` Cloudflare credentials; it does not need a `DOPPLER_TOKEN` on `public`. |
| `pendingbusiness` / `repository` | **None** | Leftover Plaid *names* (`PLAID_CLIENT_ID`, `PLAID_ENV`, `PLAID_SECRET`). Parked: leave this project as is. Do not create `pendingbusiness-runtime`. Do not touch `PLAID_CREDENTIALS_KEKS` in Doppler, GitHub, or on the `pending-business` Worker. |
| `basenative` / `repository` | **None** | Leftover project that still holds `NX_CLOUD_ACCESS_TOKEN`. The monorepo config leaves that token unset on purpose, so Nx stays on included-base billing. Leave this project alone. |

Deleted: `t4bs` (duplicate Cloudflare names only) and `warrendugan` (empty).

Root, t4bs-game, BaseNative, and PendingBusiness `doppler.yaml` files pin
`duganlabs` / `repository`. The GreenPut platform `doppler.yaml` pins the
unsynced `greenput` / `repository` runtime store.

The one service token that remains is `chief-tower-ro` on `duganlabs` /
`repository` (read-only, for the Tower). `public` CI does not use a
`DOPPLER_TOKEN`; it reads the GitHub-synced secrets directly.

## Naming

- App-scoped values in `duganlabs` / `repository` carry an `<APP>_` prefix.
  They are mapped to the unprefixed name when pushed to that app's Worker.
  Example: Doppler / GitHub `DL_LEADS_TURNSTILE_SECRETS` and `DL_LEADS_IP_SALT`
  become Worker secrets `TURNSTILE_SECRETS` and `IP_SALT` (see
  `apps/leads/deploy.json` and `apps/leads/src/index.js`). Staging Turnstile
  uses `DL_LEADS_TURNSTILE_SECRETS_STAGING`.
- Nobody sets GitHub Actions secrets by hand. The Doppler GitHub integration
  is the only writer for the synced `duganlabs` names.
- Plaid key material never goes into this repo, into CI, or into the synced
  config (`docs/PLAID-SECRETS.md`, `tools/ci/guard.sh`).

## How CI uses it

`ci.yml` deploy jobs receive the synced GitHub secrets and call
`tools/deploy/deploy.sh`. An optional `DOPPLER_TOKEN` path still exists
(`doppler run --`) but is unused on `public`. Worker secrets persist across
deploys; CI deploys code and re-pushes a secret only when the matching env
var is present and non-empty.

GreenPut's own workflow may still run `doppler run` against
`greenput` / `repository` when a token for that project is present, so
Stripe / Twilio / Calls can be pushed to `greenput-api`. That project stays
unsynced.

## Local use

```bash
doppler login   # once per machine
doppler run --  # from the repo root: injects duganlabs/repository
```

For GreenPut runtime secrets (Calls, Stripe, Twilio):

```bash
doppler run --  # from apps/greenput-platform/workspace: injects greenput/repository
```
