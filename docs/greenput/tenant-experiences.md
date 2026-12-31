# Tenant experiences: T4BS invitation and player access evidence

See [administration and membership](administration.md) for the cross-product matrix and the first verified alias checkpoint.

This is the implemented T4BS slice, not a release or certification of all tenant hosts. The public site remains coming soon. Player access is disabled by default unless the explicit `T4BS_PLAY_ENABLED` switch and the published tenant mapping permit the protected experience. No change to live routes, credentials, bindings, or public visibility is covered here.

## Verified invitation and game sign-in

The [registration store](../../libs/greenput/src/invitations.js) binds acceptance to the verified consumer and the approved, one-use invitation. The [issuer page](../../services/tenant-site/src/t4bs-enrollment.js) accepts the invitation code and presents an explicit confirmation before posting the short-lived handoff proof to `play.t4bs.com`. It sends no invitation or email, creates no CRM relationship, and grants no game permissions from waitlist consent. The [play access route](../../services/tenant-site/src/registration-routes.js) checks the original invitation grant, current verification, host-local session and active role on every game request.

The game [adapter](../../apps/t4bs/private/functions/_shared/tenant-play.js) keeps the legacy game and owner administration separate from the invited surface. The owner uses the existing shared Passkey ceremony and `t4bs.com` relying party. Invited game sessions, browser progress and share cards are scoped to their signed-in surface; old unscoped progress is not assigned by inference. Sign-out on the play surface uses an explicit same-origin POST. A revoked player cannot access the game using their previous local session.

## End an accepted player membership

A verified GreenPut consumer with an active T4BS administrator assignment uses `account.greenput.com/join/t4bs/invitations` to review the currently verified address that accepted the invitation. The first step matches the original invitation grant. The second step uses the signed, short-lived confirmation and explicitly ends only that active grant. Cancel has no effect. The transaction records the reviewing actor and time, leaves the original accepted invitation unchanged, and preserves other roles and memberships. Stale or changed grants cannot be ended with the old confirmation. The next game request performs the live membership check and denies access.

The GreenPut registration API also exposes the reviewed management command to its authorized manager. The separate T4BS administration host, additional delegated UI, reader account history, hosted enablement and live passkey enrollment are outside this proof.

## Synthetic acceptance and merge receipt

Implemented in [aggregate PR 594](https://github.com/DuganLabs/public/pull/594), merged as `df64b523c046d427fcaeefcdf2d987e6915cc29e`. The exact integrated candidate passed [repository CI](https://github.com/DuganLabs/public/actions/runs/52347731688), [GreenPut CI](https://github.com/DuganLabs/public/actions/runs/52347731687) and protected paths. Exact merged main also passed [repository CI](https://github.com/DuganLabs/public/actions/runs/52348942668) and [GreenPut CI](https://github.com/DuganLabs/public/actions/runs/52348942558); release jobs were skipped. The local aggregate passed 49 source checks and 29 compiled/browser checks, including:

- [Membership access](../../services/tenant-site/test/t4bs-membership-access.test.mjs): actual SQLite invitation approval, acceptance, host-session claim, explicit manager review and removal, actor/time audit, replay denial, unchanged acceptance history, unrelated player continued access and revoked session denial.
- [Game adapter](../../apps/t4bs/private/functions/_shared/tenant-play.test.js): daily completion, separate player rounds, legacy and invited surface isolation, invitation revocation, and cached score artwork denied for guests and legacy-host access.
- [Browser proof](../../services/tenant-site/test/t4bs-play-browser.mjs): compiled game at 390px dark touch and 1440px light keyboard, reload and sign-out, with a newly generated ephemeral virtual authenticator confirming the existing `t4bs.com` RP and credential counter advancement. All browser requests were intercepted into synthetic fixtures.
- Existing private game, operator, session and compiled Pages checks remained green. No existing device credential, real customer or production database was used; hosted access and deployment remain separately held.

## Verified waitlist choice and separate approval

The [T4BS owner waitlist chooser](../../services/tenant-site/src/t4bs-waitlist.js) at the exact admin host requires both explicit, disabled-by-default T4BS play and waitlist review flags and the existing verified, mapped primary owner session. Delegated consumer managers retain their existing issuer flow; they cannot browse the waitlist directory. Eligible confirmed entries are masked and cursor-paginated in groups of six. Selection and review precede separate recipient-matching approval, which displays a one-use code but does not send it, create a membership, or grant play. Withdrawal and recipient changes invalidate the review or approval. Cancellation is distinct and the recent activity list is bounded at 100; the existing review workflow can recover a pending reference beyond that window.

[PR 613](https://github.com/DuganLabs/public/pull/613) merged as `594db3d642a324e241ea2f4f19ce2b7298a53f4e`. [Exact PR CI](https://github.com/DuganLabs/public/actions/runs/52353068526), [protected paths](https://github.com/DuganLabs/public/actions/runs/52353068641) and [main CI](https://github.com/DuganLabs/public/actions/runs/52354265873) passed, release scope skipped. The actual predecessor T300236 was closed by PR 615.

The [source chooser proof](../../services/tenant-site/test/t4bs-waitlist.test.mjs) exercised distinct synthetic scope, withdrawn signups, matching recipient, pagination, cancellation and recovery of an older pending record. Eleven integrated source tests passed. Five [compiled and responsive browser checks](../../services/tenant-site/test/t4bs-waitlist-browser.mjs), including 390px dark touch and 1440px light keyboard, passed against local dry-built Worker SHA256 `08F3BF271C92B777A83D444055331908CCE47C9F6A4AE4B62D4AF8BE011063AA`. The shared semantic select supported script-free selection in this proof; the enhanced BaseNative custom picker and broader workspace design acceptance remain separate T940301/T940310 work. No real user, live credentials, external delivery, new host configuration, activation, or deployment was used.
