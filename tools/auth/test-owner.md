# Read-only test owner (svc-test-owner)

Automated checks sign in to private.<domain> without Warren, using a CDP virtual WebAuthn authenticator.

- **Role.** `TEST_OWNER_EMAILS` lists read-only owners (libs/basenative/src/auth/access.js `readerOwners`).
  - A passkey session for one of them passes `requireOwner` with `role: 'reader'` on GET/HEAD only.
  - Every other method is denied (`read-only`) server-side, so there are no lead submits, settings changes, PM writes or enrollment.
  - It never gets the dev or Cloudflare Access paths. It can enroll only with the setup token, never from a session.
  - On hub-mounted apps (PendingBusiness, T4BS) the app treats it as signed out and it never writes app rows.
- **Secrets (Doppler `duganlabs` only).**
  - `TEST_OWNER_EMAILS` is the svc-test-owner address. tools/deploy/deploy.sh syncs it to Workers.
  - `TEST_OWNER_CREDENTIALS` is a JSON map from rpId to credential id and private key. Only the checker uses it; it is never deployed.
  - Staging lives in config `stg`, production in `repository`.
- **Hub-mounted hosts.** private.pendingbusiness.com and private.t4bs.com are served by an app, with the shared hub at `/owner`. The checker detects this by probing `<base>/owner/login`:
  - It signs in at `/owner/login?next=/owner` and enrolls at `/owner/owner-setup`.
  - Page paths are relative to `/owner` (`/pm` means `/owner/pm`).
  - Other hosts use `/login` and `/owner-setup`.
- **Enroll** (one credential per rpId):
  - Run `doppler run -p duganlabs -c repository -- env TEST_OWNER_KEY_OUT=<tmp> node tools/auth/test-owner-check.mjs --enroll --base <origin>`.
  - The key file is written as soon as the authenticator holds the credential, before the page redirect, so a failed redirect can't orphan a key.
  - Merge the file into `TEST_OWNER_CREDENTIALS` with the doppler CLI, then delete the file.
- **Check:** `doppler run -p duganlabs -c repository -- node tools/auth/test-owner-check.mjs --base <origin> /pm` prints the login landing and one JSON line per page (status, title, headings, card count, form fields). It never submits.
- **Orphans:** `doppler run -p duganlabs -c repository -- node tools/auth/remove-orphan-test-owner.mjs --rp <domain> [--expect N] [--apply --expect N] (`--expect` is required with `--apply`)`.
  - It is a dry run by default.
  - It removes only dl-leads rows whose email is the test owner's and whose rp_id is `<domain>`, other than the kept credential. The owner's keys never match.
- **Revoke (one step):** `tools/auth/revoke-test-owner.sh <staging|production>`. Sessions stop on the next request.
