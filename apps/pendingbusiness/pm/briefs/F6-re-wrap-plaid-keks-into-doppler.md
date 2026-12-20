# F6 — Re-wrap Plaid KEKs into Doppler

- status: proposed
- owner: tpm
- tier: 3
- worker: CTO +1
- cards: T8
- priority: P3
- source: CTO per Chief, 2026-12-05
- decision: Chief, 2026-12-05

## Problem

`PLAID_CREDENTIALS_KEKS` is on the secrets waiting list. It exists only as a secret on the Worker `pending-business`. Cloudflare cannot read it back, and it is not in Doppler `duganlabs/prd_pending_business`. `PLAID_CLIENT_ID`, `PLAID_ENV`, and `PLAID_SECRET` are already in that config. `PLAID_CREDENTIALS_KEK_CURRENT` is the non-secret var `"1"` in `apps/pendingbusiness-app/workspace/worker/wrangler.toml`.

Plaid `client_id` and `secret` sit in D1 table `plaid_credentials`, envelope-encrypted (`pbenc:v1` in `worker/src/crypto/plaidCredentials.ts`). The offline script `worker/scripts/rewrap-plaid-credentials.mjs` defaults to `--remote`, which writes the live database.

Chief, 2026-12-05: do the re-wrap inside the deployed Worker. It already holds the current key binding, so it can decrypt with that binding and write under a new key that comes from Doppler project `duganlabs`. That decision satisfies the charter escalation for irreplaceable data. The backup, rollback, and log rules below still apply.

The script name stays `pending-business`. `dl-pendingbusiness` keeps `service = "pending-business"` on the `APP` binding (`apps/pendingbusiness/wrangler.toml`).

## Users

Owner. An invited member feels this only if a bad re-wrap leaves the stored Plaid credentials undecryptable.

## Outcome

The deployed Worker reads each stored `plaid_credentials` row with the existing key binding or the new Doppler key, and writes only under the new key from Doppler project `duganlabs`. The Worker script stays `pending-business`.

## Scope

In: a private D1 backup of `plaid_credentials` before any write; an in-Worker re-wrap that tries the old binding and the new Doppler key on read, and writes only with the new key; an idempotent run that reports counts only; a check that every row decrypts under the new key before the old binding is removed; secrets pushed only from Doppler project `duganlabs`.

Out: any Worker rename. The script stays `pending-business` and the `APP` binding stays `service = "pending-business"`. The offline `--remote` re-wrap script is not this migration. A second Doppler project. `AUTH_PASSWORD`. Changing D1 database `pendingbusiness`, binding `DB`, or the `ASSETS` binding. Moving the CHI-29 `/owner` and `/owner/*` routes off `dl-pendingbusiness`.

Sequenced after pendingbusiness T5 (apex sign-in) and T7 (unified login).

## Acceptance criteria

- [ ] A private D1 backup or export of `plaid_credentials` is taken before anything runs, verified on ciphertext (the row is present and uses the `pbenc:v1` prefix), and never stored in a repo or shared location.
- [ ] During the migration the Worker reads with both the old key binding and the new Doppler key, and writes only with the new Doppler key.
- [ ] The re-wrap is idempotent and reports only counts (rows seen, re-wrapped, failed), never values, key material, or plaintext.
- [ ] Every row decrypts with the new key before the old binding is removed.
- [ ] A rollback path is written down before the live re-wrap: the old key still decrypts the private backup, and the live rows can be restored from that backup.
- [ ] Logs, the repo, and messages contain no plaintext Plaid credentials and no key material. Worker secrets come only from Doppler project `duganlabs` through `tools/deploy/push-runtime-secrets.sh`.
- [ ] No Worker rename. The script stays `pending-business`. The `APP` service binding stays `service = "pending-business"`.

## Metrics

none

## Links

- `apps/pendingbusiness-app/workspace/worker/src/crypto/plaidCredentials.ts`
- `apps/pendingbusiness-app/workspace/worker/wrangler.toml`
- `apps/pendingbusiness/wrangler.toml`
- `standards/secrets-doppler.md`
- `docs/org/DOPPLER.md`
- `docs/adr/0007-public-monorepo-control-plane.md`
- Sequenced after pendingbusiness/T5 and pendingbusiness/T7
- decision: Chief, 2026-12-05
