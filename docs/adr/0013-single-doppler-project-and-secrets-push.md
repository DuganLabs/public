# ADR 0013 — One Doppler project, with GitHub Actions secret pushes

- Status: Accepted
- Date: 2026-12-05

## Context

ADR 0004 put every project in its own Doppler project. ADR 0007 narrowed that to one project and one synced config, `duganlabs/repository`, with a Plaid exception in an unsynced config. The monorepo then needed a way to push Worker secrets without setting tokens by hand or granting a write token on a local machine.

## Decision

All secrets stay in the single Doppler project `duganlabs`. That project is organized into a `repository` config (the only GitHub Actions sync) plus `dev`, `stg`, and `prd` environments with unsynced per-target configs for runtime secrets. Doppler → Worker secret pushes run in GitHub Actions (`secrets-push`) using read-only per-config service tokens. Those tokens are stored only in `duganlabs/repository` so the existing sync delivers them; they are not set as GitHub secrets by hand. This supersedes ADR 0004 and the "one project and one config" wording in ADR 0007. Plaid material remains runtime-only in an unsynced config, as already documented.

## Consequences

- Worker and GitHub secrets are not edited directly; the change is made in Doppler and pushed by the workflow.
- A single shared `DOPPLER_TOKEN` is not used to cover every runtime config; each push target has its own read-only token name in the synced `repository` config.
- Layout and naming are documented in `docs/org/DOPPLER.md`.

## Links

- [PR #88](https://github.com/DuganLabs/public/pull/88), [PR #94](https://github.com/DuganLabs/public/pull/94), [PR #110](https://github.com/DuganLabs/public/pull/110), [PR #114](https://github.com/DuganLabs/public/pull/114)
- Chief log, 2026-12-05 2:00 PM PT (CTO option A: read-only per-config tokens)
- [docs/org/DOPPLER.md](../org/DOPPLER.md)
- [ADR 0004](0004-doppler-for-secrets.md), [ADR 0007](0007-public-monorepo-control-plane.md)
