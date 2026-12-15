# Read-only test owner (svc-test-owner)

Automated checks sign in to private.<domain> without Warren, using a CDP virtual WebAuthn authenticator.

- **Role.** `TEST_OWNER_EMAILS` lists read-only owners (libs/basenative/src/auth/access.js `readerOwners`). A passkey
  session for one of them passes `requireOwner` with `role: 'reader'` on GET/HEAD only; every other method is
  denied (`read-only`) server-side, so no lead submit, settings, PM writes or enrollment. It never gets the dev or
  Cloudflare Access paths, and it can enroll only with the setup token (never from a session).
- **Secrets (Doppler `duganlabs` only).** `TEST_OWNER_EMAILS` (the svc-test-owner address; synced to Workers by
  tools/deploy/deploy.sh) and `TEST_OWNER_CREDENTIALS` (JSON map rpId to credential id and private key; used only by
  the checker, never deployed). Staging lives in config `stg`, production in `repository`.
- **Enroll** (normal /owner-setup path with the setup token; one credential per rpId):
  `doppler run -p duganlabs -c repository -- doppler run -p duganlabs -c stg --preserve-env -- env TEST_OWNER_KEY_OUT=<tmp> node tools/auth/test-owner-check.mjs --enroll --base <origin>`,
  merge the file into `TEST_OWNER_CREDENTIALS` with the doppler CLI, then delete the file.
- **Check:** `doppler run -p duganlabs -c stg -- node tools/auth/test-owner-check.mjs --base <origin> /pm /pm/briefs/F2`
  prints one JSON line per page (status, title, headings, card count, form fields). It never clicks or submits.
- **Revoke (one step):** `tools/auth/revoke-test-owner.sh <staging|production>`. Sessions stop on the next request.
