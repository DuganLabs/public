# F6 — Re-wrap Plaid KEKs in Doppler and rename Worker

- status: proposed
- owner: tpm
- cards: T8
- priority: medium
- source: CTO per Chief, 2026-12-05
- escalate: chief

## Problem

The private app Worker script is still `pending-business` (`apps/pendingbusiness-app/workspace/worker/wrangler.toml`). It serves `private.pendingbusiness.com/*`, with D1 binding `DB` on database `pendingbusiness` and an `ASSETS` binding. `dl-pendingbusiness` binds to that script as service `APP` (`service = "pending-business"` in `apps/pendingbusiness/wrangler.toml`). The same host's `/owner` and `/owner/*` routes stay on `dl-pendingbusiness` (CHI-29, card T3, roadmap R3).

`PLAID_CREDENTIALS_KEKS` is on the secrets waiting list. It exists only as a Worker secret. Cloudflare cannot read it back. It is not in Doppler `duganlabs/prd_pending_business`. `PLAID_CLIENT_ID`, `PLAID_ENV`, and `PLAID_SECRET` are already in that config. `PLAID_CREDENTIALS_KEK_CURRENT` is the non-secret var `"1"` in `wrangler.toml`. The manifest pushes `OWNER_EMAIL` from `prd_pending_business`. `AUTH_PASSWORD` is also on the Worker and current repo code does not read it.

Plaid `client_id` and `secret` sit in D1 table `plaid_credentials`, envelope-encrypted (`pbenc:v1` in `worker/src/crypto/plaidCredentials.ts`). A rotation re-wraps the data-encryption key (`rewrapField`, `worker/scripts/rewrap-plaid-credentials.mjs`) and leaves the field ciphertext in place. The script defaults to `--remote`, which writes the live database. It has no dry-run flag.

Worker secrets are allowed only when they come from Doppler project `duganlabs`, and the only writer is `tools/deploy/push-runtime-secrets.sh` (`docs/org/DOPPLER.md`).

## Users

Owner. An invited member feels this only if a bad rotation leaves the stored Plaid credentials undecryptable.

## Outcome

The Worker reads its secrets from `duganlabs/prd_pending_business`, the stored `plaid_credentials` row decrypts under the new KEK version, the old version is retired only after that check, and the script name is `pendingbusiness-app` with the same routes, bindings, and D1 database.

## Scope

In: place the existing KEK material in `duganlabs/prd_pending_business` without printing it; add a new KEK version and re-wrap the stored row's DEK; verify decrypt; retire the old version only after that; rename the script from `pending-business` to `pendingbusiness-app`, including the `APP` service binding, the secrets manifest, and the health `service` field. Push with `tools/deploy/push-runtime-secrets.sh`.

Out: a second Doppler project. `AUTH_PASSWORD` (leave it; this brief does not rotate or delete it). Changing D1 database `pendingbusiness`, binding `DB`, or the `ASSETS` binding. Moving the CHI-29 `/owner` and `/owner/*` routes off `dl-pendingbusiness`. Rewriting the field ciphertext. The rotation path re-wraps the DEK only.

Chief escalation before any execution step. The stored rows cannot be rebuilt from Cloudflare: the current KEK cannot be read back, and a new key without that value makes `plaid_credentials` undecryptable. That is the charter rule for irreplaceable data.

## Acceptance criteria

- [ ] Chief escalation is recorded before any execution step, because a wrong key makes the stored Plaid rows undecryptable.
- [ ] A verified backup or export of the encrypted `plaid_credentials` data exists before any re-wrap. The check is on ciphertext (the row is present and uses the `pbenc:v1` prefix). The export note holds no key and no plaintext.
- [ ] A dry run on a copy of that encrypted data succeeds before any write to the live D1 database. `--remote` writes production, so it is not the dry run.
- [ ] The old KEK version stays configured until a decrypt under the new version is verified, and is retired only after that.
- [ ] A rollback path is written down before the live re-wrap: the old version still decrypts the backup, and the live row can be restored from that backup.
- [ ] Logs, the repo, and messages contain no plaintext Plaid credentials and no key material.
- [ ] The Worker rename keeps routes, bindings, and D1 intact. `private.pendingbusiness.com/*` stays on this Worker. The CHI-29 `/owner` and `/owner/*` routes stay on `dl-pendingbusiness`. The `APP` binding follows the new script name in the same change. Any downtime stays inside the window the execution plan states before the cut.
- [ ] After the cut, every secret on the Worker is one Doppler `duganlabs` holds and `tools/deploy/push-runtime-secrets.sh` pushed.

## Metrics

none

## Links

- `apps/pendingbusiness-app/workspace/worker/src/crypto/plaidCredentials.ts`
- `apps/pendingbusiness-app/workspace/worker/scripts/rewrap-plaid-credentials.mjs`
- `apps/pendingbusiness-app/workspace/worker/wrangler.toml`
- `apps/pendingbusiness/wrangler.toml`
- `docs/PLAID-SECRETS.md`
- `docs/org/DOPPLER.md`
- `tools/secrets/manifest.json`
- CHI-29: pendingbusiness/T3, roadmap R3
