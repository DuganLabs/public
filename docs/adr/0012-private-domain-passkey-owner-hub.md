# ADR 0012 — private.<domain> owner hub with a passkey, rpId = apex

- Status: Accepted
- Date: 2026-12-05

## Context

ADR 0007 put previous live-site content behind Cloudflare Access at `private.<domain>`. Owner login later moved to passkeys. Access was then removed from that gate.

## Decision

The owner hub lives only on `private.<domain>`, behind a shared passkey login. WebAuthn `rpId` is the site's apex (registrable domain) so the apex, `www`, and app hosts share credentials. Apex `/app` redirects to `private.`. This replaces Cloudflare Access for that gate. Stale Access config was dropped in the same rollout.

## Consequences

- A passkey registered for a site works across that site's apex and `private.<domain>` hosts.
- Cloudflare Access is no longer the owner-area gate for these domains.
- This supersedes the Access bullet in [ADR 0007](0007-public-monorepo-control-plane.md).

## Links

- [PR #77](https://github.com/DuganLabs/public/pull/77), [PR #78](https://github.com/DuganLabs/public/pull/78), [PR #81](https://github.com/DuganLabs/public/pull/81), [PR #86](https://github.com/DuganLabs/public/pull/86), [PR #100](https://github.com/DuganLabs/public/pull/100), [PR #102](https://github.com/DuganLabs/public/pull/102)
- [PR #72](https://github.com/DuganLabs/public/pull/72) (T4BS game `RP_ID` stays the apex)
- `libs/coming-soon/src/site.js` (`relyingPartyId`)
