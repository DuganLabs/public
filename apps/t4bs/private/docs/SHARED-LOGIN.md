# Shared owner login on private.t4bs.com (t4bs/T7, brief pendingbusiness/F5)

private.t4bs.com has one sign-in: the shared BaseNative passkey login that the dl-t4bs Worker (apps/t4bs/www) serves at `/owner/login`. The game's passkey modal, `/api/auth/login-*`, `/api/auth/register-*`, `/api/auth/logout` and its own session cookie are retired. `/login` returns a 301 to `/owner/login?next=<same-origin path>`. Signing out goes to `/owner/logout`.

## How it fits together

- **Passkeys.** The hub offers both existing owner passkeys: the dl-leads `owner_passkeys` key tagged `t4bs.com`, and the game's own key in tabs-db `credentials` (handle `wmd`). A Worker can't bind to a Pages project, so dl-t4bs binds tabs-db as `GAME_DB` (production only). `src/game-passkeys.js` serves it to the unchanged shared login as `env.APP`, using the same `/internal/owner-passkeys` contract PendingBusiness uses. The hub writes to tabs-db only to bump a verified key's counter and fill an empty `rp_id`. `OWNER_HANDLES = "wmd"` maps that key to the primary owner.
- **Session.** The game's Pages Functions ask the hub who a `dl_owner_session` cookie belongs to, over the `OWNER` service binding (`withOwnerSessionProbe`, `*.internal` only) (`functions/_shared/owner-session.js`). Mapping:
  - The primary owner is the `ADMIN_HANDLES` row `wmd`. It is created only if missing, and its admin role is seeded.
  - The read-only test owner and any other owner are not game users. They see the player view and never cause a row write.
  - Anything else, including no cookie, a refused probe or a hub that isn't deployed, reads as signed out (fail closed).

## Migration 0008

`migrations/0008_credentials_rp_id.sql` adds `credentials.rp_id` and backfills NULL or blank to `t4bs.com` (every game key was created under rpId `t4bs.com`). It is additive. `tools/deploy/deploy.sh` applies it after the Pages deploy (`wrangler d1 migrations apply tabs-db --remote`).

The proof is `tests/shared-login-migration.test.js`. It seeds the production-shaped record before 0008, runs schema.sql and every migration on SQLite, then signs both keys in through the real shared login, hub wrapper, probe and `currentUser`. Without 0008 it fails ("no such column: rp_id"). It also fails without the GAME_DB wrapper (the game key is never offered) and without the mapping (the cookie never becomes `wmd`).

## Deploy order: hub before app

1. **dl-t4bs (hub) first:** GAME_DB binding, probe, `OWNER_HANDLES`. Until 0008 has run, `game-passkeys.js` falls back to the untagged columns, so the game key keeps signing in (it is offered only on this hub).
2. **t4bs (game) second:** the `OWNER` binding, the new `currentUser`, the /login 301, then migration 0008.

CI deploys both in one production matrix. If the game lands first, it reads everyone as signed out until the hub is live (fail closed; there is no lockout and no data change). To force the order, run `deploy_apps=t4bs`, then `t4bs-game`.

## Rollback

- **Code:** revert the PR. The game's old auth endpoints come back with it. Its old session rows (`user_sessions`) were never deleted, so the game key works there again.
- **Data:** `ALTER TABLE credentials DROP COLUMN rp_id;` on tabs-db leaves every key and counter in place (tested). It's optional, because the old code ignores the column.
- **Hub only:** remove the `GAME_DB` binding. The dl-leads key still signs in.
