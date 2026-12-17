# Shared login (brief F5, card pendingbusiness/T7)

PendingBusiness has one sign-in: the BaseNative owner passkey login at
`private.pendingbusiness.com/owner/login` (rpId `pendingbusiness.com`), served by the
`dl-pendingbusiness` Worker next to this app. The app's own `pb_auth` cookie, `/login` page
and passkey ceremony (`/api/auth/{register,login}-*`) are retired.

## How a request is signed in

1. The shared login verifies a passkey (keys from `owner_passkeys` and, through the `APP`
   binding, this app's `credentials` table) and sets `dl_owner_session` (HttpOnly, `Path=/`)
   on `private.pendingbusiness.com`.
2. The app (`worker/src/auth/owner-session.ts`) sends that cookie and the request method to the
   hub over the `OWNER` service binding (`/internal/owner-session`, reachable only on a
   `*.internal` host). The hub answers with `requireOwner`: owner, read-only test owner
   (GET/HEAD only), or 401. `OWNER_AUTH_SECRET` never leaves the hub.
3. The email maps to a `users` row (`worker/src/auth/session.ts`): the row with that email;
   else, for the first `OWNER_EMAILS` entry, the seeded admin row (`ADMIN_HANDLES`); else a new
   empty row for that signed-in owner or test owner. Nobody ever lands on another person's row.
4. Pages without a session 302 to `/owner/login?next=<page>`; `/login` 301s there (default
   `next=/app`) and expires `pb_auth`. Sign-out is `/owner/logout`. New passkeys are added on
   `/owner/owner-setup`.

## Migration

- D1 `migrations/0007_credentials_rp_id.sql` (applied by the deploy workflow) adds
  `credentials.rp_id` and tags every existing row `pendingbusiness.com`, the RP_ID they were
  registered under. No key, counter, user or app row changes. A key that signs in later is
  tagged lazily by `/internal/owner-passkeys/counter` if it was ever untagged.
- Proven without anyone signing in: `worker/test/shared-login-migration.test.ts` seeds three
  credential records in the exported table shape before 0007, runs the real migrations, signs
  each key in through the real shared login and verifier, and checks the session resolves to
  the same app user. Live check: `tools/auth/test-owner-check.mjs` with svc-test-owner.
- Deploy order: `dl-pendingbusiness` (serves the probe) before `pending-business`. If the app
  deploys first, nobody is signed in until the hub deploys; no data is touched.

## Rollback

1. Revert the PR and redeploy both Workers. The app goes back to `pb_auth`; its
   `user_sessions`, `challenges` and `credentials` tables were never modified, so old
   passkeys and the app login work as before (users sign in once more).
2. Optional: `ALTER TABLE credentials DROP COLUMN rp_id;` with
   `wrangler d1 execute pendingbusiness --remote`. The previous code never reads the column, so
   leaving it is safe.
