# ADR 0009 — DuganLabs/public is public and main is PR-only

- Status: Accepted
- Date: 2026-11-28

## Context

The monorepo holds every DuganLabs domain and its control plane. ADR 0007 already made the repo public (free CI minutes) and forbade secrets or personal data in the tree. A further rule was needed for how changes reach `main`.

## Decision

`DuganLabs/public` stays public. `main` is PR-only. GitHub ruleset 28319573 ("main: PR-only, green checks to merge") applies to the default branch, is active, has no bypass actors, and requires a pull request plus the GitHub Actions `verify` check (also no deletion and no force-push). Agents merge their own in-repo PRs, authored as the owner identity, once checks are green. They do not merge fork or outside-contributor PRs.

## Consequences

- Every change, including agent work, lands through a pull request with green `verify`.
- Docs-only PRs still have to report the required `verify` check ([PR #43](https://github.com/DuganLabs/public/pull/43)).
- The protected-branch flow is documented in-repo by [PR #44](https://github.com/DuganLabs/public/pull/44).

## Links

- Chief log, 2026-11-28 7:40 PM PT (Warren t411u / t412u)
- [PR #44](https://github.com/DuganLabs/public/pull/44)
- [PR #43](https://github.com/DuganLabs/public/pull/43)
- [ADR 0007](0007-public-monorepo-control-plane.md)
