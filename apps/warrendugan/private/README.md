# warrendugan-private

The legacy warrendugan.com site, served only at **private.warrendugan.com** (home at
`/site`) behind the shared owner passkey gate in `dl-warrendugan` (`apps/warrendugan`,
`createPrivateGate`), which reaches this Worker through its `UPSTREAM` service binding.

- Worker: `warrendugan-private` (was `warrendugan-www`, ported 2026-12-05 from the archived
  `DuganLabs/warrendugan` repo, `apps/www`). No routes, no workers.dev, no D1, no secrets.
- `/contact` is static: visitor notes go through the apex lead form (`dl-leads`).
- Not ported: `apps/sys` (sys.warrendugan.com daily-ops dashboard). It holds personal
  health and family schedule content, which cannot live in this public repo.
