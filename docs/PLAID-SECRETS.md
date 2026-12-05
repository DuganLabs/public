# Plaid secrets: runtime-only, never in CI

**Rule.** Plaid key material (today `PLAID_CREDENTIALS_KEKS`; any future `PLAID_*`
secret) never goes into GitHub secrets, the GitHub-synced Doppler config, CI
logs, or the repo. It belongs in the unsynced Doppler config **`duganlabs/prd_pending_business`**
(no GitHub sync). From there the owner sets it on the `pending-business`
Worker as a **Cloudflare runtime secret**. Worker secrets persist across
`wrangler deploy`, so CI deploys code without ever seeing the key. The app
reads it from `env` at runtime (`worker/src/crypto/plaidCredentials.ts`).

Today `PLAID_CREDENTIALS_KEKS` is still only on the Worker. It cannot be read
back from Cloudflare. Do not rotate it, and do not generate a replacement,
until the existing value can be placed in `duganlabs/prd_pending_business`
and every `plaid_credentials` row is re-wrapped if a new version is added.
`PLAID_CLIENT_ID`, `PLAID_ENV`, and `PLAID_SECRET` already live in that
config. See `docs/org/DOPPLER.md`.

The Plaid `client_id` and `secret` themselves are not env vars. They are entered in the
app and stored envelope-encrypted in D1 (`plaid_credentials`, migration 0003)
under this key.

Guards:
- `deploy.yml` fails if any workflow (or `scripts/pipeline.sh`) references a Plaid secret.
- In the DuganLabs monorepo, `tools/ci/guard.sh` does the same for `.github/`,
  `tools/deploy/` and every app's `deploy.json` and `wrangler.toml`.

## Why not the Doppler -> Cloudflare integration?
Doppler's Cloudflare sync targets Pages only; it has no Workers-secrets sync.
`scripts/set-plaid-secret.sh` pipes the value straight from `doppler secrets get` into
`wrangler secret put`. It is never printed, written to disk, or exported.

## Doppler plan fit (Developer, free)
Limits: 10 projects, 4 environments per project, 10 configs per environment, 5 config syncs.
One project (`duganlabs`) holds every secret. Plaid *names* live in the unsynced
branch config `prd_pending_business`. The KEK is not there yet. Do not add a
second project.

## Placing the existing KEK in Doppler (owner)
Do this only if you still have the exact JSON the Worker has today, e.g.
`{"1":"<base64>"}`. Cloudflare cannot read the current value back. If you
do not have it, leave the Worker secret as it is and do not generate a new
key (that would fail to decrypt stored `plaid_credentials` rows).

1. **Set the existing value in Doppler** without printing it:
   `doppler secrets set PLAID_CREDENTIALS_KEKS -p duganlabs -c prd_pending_business`
   (paste once at the prompt). Do not add a new version unless you also
   re-wrap D1 rows (`worker/scripts/rewrap-plaid-credentials.mjs`).
2. **Set it on the Worker from Doppler** (safe if the value is unchanged):
   `pnpm exec wrangler login && scripts/set-plaid-secret.sh`
   - The script validates the shape (32-byte keys) without printing, then runs `wrangler secret put`.
3. **Owner email** already lives in `duganlabs/prd_pending_business` as
   `OWNER_EMAIL` and on the Worker. Push updates with
   `tools/deploy/push-runtime-secrets.sh prd_pending_business pending-business`.
   - It is no longer a `[vars]` entry, so the address is not in the (soon public) code.
   - It is currently only declared in `env.ts`, so removing the var has no runtime effect.
5. **Verify.** Run `cd worker && pnpm exec wrangler secret list`.
   - It should list `OWNER_EMAIL` and `PLAID_CREDENTIALS_KEKS` (names only).
   - In the app, load Plaid settings to confirm decryption works.
6. **Merge and deploy this change** (your yes).
   - The deploy job no longer has the secret-push step, and the guard step passes.
   - Check the run log: there should be no `PLAID` lines except the guard's grep.
7. **Delete the GitHub secret** (your yes; irreversible):
   `gh secret delete PLAID_CREDENTIALS_KEKS -R DuganLabs/PendingBusiness`
   Also confirm no org-level secret of that name exists:
   `gh secret list --org DuganLabs`.

## Rotation
1. `openssl rand -base64 32`, then add it as a new version in Doppler
   `duganlabs/prd_pending_business`, keeping the old one: `{"1":"<old>","2":"<new>"}`.
2. `scripts/set-plaid-secret.sh`.
3. Bump `PLAID_CREDENTIALS_KEK_CURRENT` in `worker/wrangler.toml` and deploy.
4. `worker/scripts/rewrap-plaid-credentials.mjs` re-wraps existing rows. Run it under
   `doppler run -p duganlabs -c prd_pending_business -- ...` on your machine.
5. When every row reports the new version, remove the old version in Doppler and
   run `scripts/set-plaid-secret.sh` again.

## Residual risk (accepted, mitigated)
CI still deploys code, and that code reads the key at runtime. A malicious change could
exfiltrate it from inside the Worker.

Mitigations:
- CODEOWNERS review on `worker/src/crypto/**` and the Plaid routes.
- Branch protection on main.
- The production GitHub environment requires your approval.
- Fork PRs never receive deploy secrets.
