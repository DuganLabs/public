# F5 — Unified consumer identity

- status: done
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R6
- cards: T7
- prs: https://github.com/DuganLabs/public/pull/63
- decision: Chief, 2026-12-05

## Problem

A consumer identity was scoped to one provider workspace. #63 adds a global consumer account with passkeys, Google and Apple OAuth, and links to provider CRM customers.

## Users

Consumers who sign in with a passkey or with Google or Apple and use more than one provider workspace.

## Outcome

One consumer account can hold a passkey, a Google or Apple OAuth identity, and links to provider workspaces.

## Scope

In: GreenPut consumer accounts, consumer passkeys, Google and Apple OAuth, and `consumer_provider_links` (migration `048-consumer-accounts`).
Out: contractor workspace passkeys (`/api/auth/webauthn/*`) and the coming-soon owner gate.

## Acceptance criteria

- [x] Migration `048-consumer-accounts` creates `consumer_accounts`, `consumer_passkeys`, `consumer_oauth_identities` (google, apple), and `consumer_provider_links`
- [x] API OAuth routes start Google and Apple (`apps/greenput-platform/workspace/apps/api/src/routes/oauth.ts`)
- [x] Customer-portal routes read `consumer_provider_links` (`apps/greenput-platform/workspace/apps/api/src/routes/customer-portal.ts`)

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pull/63
