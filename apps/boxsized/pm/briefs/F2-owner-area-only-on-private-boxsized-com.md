# F2 — Owner area only on private.boxsized.com

- status: done
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R2
- epic: E3
- cards: T2
- prs: https://github.com/DuganLabs/public/pull/86

## Problem

Owner pages sat on the apex /app behind Cloudflare Access, separate from the rest of the owner tooling.

## Users

The owner.

## Outcome

private.boxsized.com is the only owner area, behind the shared passkey login. The apex is the public page and lead form.

## Scope

In: passkey gate, hub, leads, apex /app 301.
Out: new owner features.

## Acceptance criteria

- [x] apex /app answers 301 to private.boxsized.com
- [x] private.boxsized.com requires the owner passkey session (libs/coming-soon gate)

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pull/86
