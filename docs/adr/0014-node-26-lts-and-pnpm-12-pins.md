# ADR 0014 — Node 26 LTS and pnpm 12 pins

- Status: Accepted
- Date: 2026-12-05

## Context

Agents, CI, and local checkouts need the same Node and pnpm versions.

## Decision

On 2026-12-05 the latest LTS was pinned: Node 26.14.0 (`.nvmrc` / `.node-version`) and pnpm 12.26.0 (`packageManager` in the root and in each product workspace). GitHub Actions reads those files via `node-version-file` and `pnpm/action-setup`. [PR #90](https://github.com/DuganLabs/public/pull/90) records the verification of that pin.

## Consequences

- Local toolchains should match those pins (Homebrew or Corepack).
- Workspaces set `pmOnFail: ignore` so the lockfile stays a single YAML document that Nx and other readers can parse, as documented in `AGENTS.md` when this pin landed.

## Links

- Chief, relaying Warren's 2026-12-05 ask to pin the latest LTS
- [PR #90](https://github.com/DuganLabs/public/pull/90)
