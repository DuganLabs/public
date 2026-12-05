# ADR 0011 — BaseNative is the shared base, in this monorepo

- Status: Accepted
- Date: 2026-11-28

## Context

ADR 0001 already named BaseNative as the source of truth for shared code patterns, when those packages lived in a separate public repo. ADR 0007 restated that BaseNative packages would stay in that repo and that only the marketing site would live here.

## Decision

BaseNative remains the shared design system and runtime (`@basenative/*`). Its source now lives in this monorepo at `apps/basenative-framework`. The basenative.com marketing site stays in `apps/basenative`. This supersedes ADR 0007's statement that the packages stay in a separate BaseNative repo.

## Consequences

- Changes to `@basenative/*` are made here and ship through this repo's PR flow.
- Site chrome still belongs in `libs/coming-soon`; product UI tokens and components belong in `apps/basenative-framework`.

## Links

- [PR #48](https://github.com/DuganLabs/public/pull/48)
- [ADR 0001](0001-basenative-is-source-of-truth.md)
- [ADR 0007](0007-public-monorepo-control-plane.md)
