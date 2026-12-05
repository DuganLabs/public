# Secrets and Doppler

**One project:** Doppler `duganlabs`. **One synced config:** `repository`
(the only GitHub Actions sync on `DuganLabs/public`). Runtime secrets live
in unsynced branch configs under `dev`, `stg`, and `prd`. Nobody sets
GitHub secrets by hand.

**Hard rule:** no secret may sit on Cloudflare Workers, Pages, GitHub, or a
machine except by coming through `duganlabs`. `tools/deploy/push-runtime-secrets.sh`
is the only writer of Worker secrets. `tools/secrets/drift.mjs` fails CI when
a Worker or Pages project has a secret name that is not in its Doppler
config. See `docs/org/DOPPLER.md` for the tree and the Developer-plan caps.

| Kind | Where | Examples |
|---|---|---|
| CI secrets | `duganlabs/repository` → GitHub sync | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| Owner gates | `duganlabs/prd_gates` (and `stg_gates`, `dev_gates`); also still in `repository` until CI stops reading the GitHub names | `OWNER_AUTH_SECRET`, `OWNER_EMAILS`, `OWNER_SETUP_TOKEN` |
| Leads runtime | `duganlabs/prd_leads` and `stg_leads` (Worker names). Synced copies stay prefixed as `DL_LEADS_*` | `TURNSTILE_SECRETS`, `IP_SALT`, `LEAD_WEBHOOK_URL`, `LEAD_WEBHOOK_SECRET` |
| GreenPut marketing | `duganlabs/prd_greenput_marketing` (and stg/dev), never synced | None. Lead alerts send through the Cloudflare Email Sending `send_email` binding (no key); `EMAIL_FROM` is a plain var in `wrangler.toml`. `SENDGRID_API_KEY` is only an optional fallback |
| GreenPut runtime | `duganlabs/prd_greenput_api`, never synced | `STRIPE_SECRET_KEY`, `TWILIO_AUTH_TOKEN`, `CALLS_APP_SECRET` |
| PendingBusiness runtime | `duganlabs/prd_pending_business`, never synced | `PLAID_CLIENT_ID`, `PLAID_ENV`, `PLAID_SECRET` |
| Terraform inputs | `repository`, as `TF_VAR_*`, used only on the owner's machine | `TF_VAR_account_id`, `TF_VAR_owner_emails` |
| Nx Cloud token | `duganlabs/dev_nx` only; unset on the synced config so Nx stays on included-base billing | `NX_CLOUD_ACCESS_TOKEN` |
| **Plaid KEK (waiting)** | On the `pending-business` Worker only, until the owner can place the existing value in `prd_pending_business` without rotating it | `PLAID_CREDENTIALS_KEKS` |

- Per-target runtime configs use the Worker secret name directly. The synced
  config still uses an `<APP>_` prefix for values CI maps at deploy time.
- Worker secrets persist across deploys. CI deploys code; it re-pushes a
  secret only when the matching GitHub env var is present and non-empty.
- **Plaid:** `PLAID_*` never appears in workflows, GitHub secrets, the
  synced config, or CI logs (`docs/PLAID-SECRETS.md`, `tools/ci/guard.sh`).
  Do not rotate `PLAID_CREDENTIALS_KEKS` without re-wrapping D1 rows.
- **Developer (free) plan:** 10 projects, 4 environments per project, 10
  configs per environment, 5 syncs, 50 service tokens. No config
  inheritance and no cross-config references on this plan. Doppler has no
  Workers-secrets sync (Pages only), hence the `wrangler secret bulk` push.
