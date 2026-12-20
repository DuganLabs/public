# F43 — Workspace lockfile consolidation, Nx alignment, GreenPut advisories, and BaseNative convergence

- status: accepted
- owner: tpm
- epic: E20
- cards: T930104
- priority: P1
- size: L
- lane: cto
- tier: 3
- worker: CTO +1
- source: Warren mandate, 2026-12-19

## Problem

Grok's B- audit highlighted workspace fragmentation (6 lockfiles, mixed `pnpm` and `npm` in T4BS, 4 Nx versions `22.7` through `24.0.7`), 2 high-severity production dependency advisories in GreenPut, GreenPut pinned to `@basenative/*@2.3.2` while other apps are on `3.3.1`, and `libs/basenative` re-implementing functionality instead of consuming `@basenative/theme` and `@basenative/components`.

## Users

DuganLabs engineering, CI/CD, and security posture.

## Outcome

A single cohesive workspace toolchain (pnpm everywhere, aligned Nx versions), zero high-severity GreenPut prod advisories, and a unified `@basenative/*` dependency graph without split-brain duplication.

## Scope

In:
- Move `apps/t4bs/private` off `npm` onto `pnpm` and align Nx versions across workspaces.
- Clear GreenPut's 2 high-severity production dependency advisories.
- Upgrade GreenPut `@basenative/*` from `2.3.2` to `3.3.x`.
- Converge `libs/basenative` onto `@basenative/theme` and `@basenative/components`.

Out:
- Live DNS or D1 cutover (covered in E19).

## Acceptance criteria

- [ ] `apps/t4bs/private` installs and builds cleanly via `pnpm`.
- [ ] All nested workspaces align on one current Nx major version.
- [ ] GreenPut reports zero high-severity production dependency advisories.
- [ ] `libs/basenative` and GreenPut consume unified `@basenative/*` `3.3.x` packages.

## Metrics

Reduced lockfile count, 1 Nx version across workspaces, 0 high-severity GreenPut prod advisories.

## Links

- Epics: `pm/EPICS.md`
- Design system: `docs/design-system/README.md`
