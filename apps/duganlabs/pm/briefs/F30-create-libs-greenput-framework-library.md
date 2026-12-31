# F30 — Create libs/greenput, the GreenPut framework library

- status: dropped
- dropped: stale: libs/greenput already exists on main (Chief, 2026-12-16)
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E12
- cards: T54
- priority: P1
- size: M
- after: F26
- source: Chief, 2026-12-05 (the owner's direction: two framework roots, Built on GreenPut with BaseNative)
- prs: 

## Problem

Reusable GreenPut mechanics (lead flows, the consent ledger and CMP, email subscribe, billing and hosting IaC) today live inside `apps/greenput-platform/workspace`, mixed with deployable apps (API, platform, marketing, tenant sites). Other domains cannot take a clean dependency on that framework. Library code is otherwise BaseNative; GreenPut is the exception, and it needs its own framework root the way BaseNative has `libs/basenative`.

Status 2026-12-14: libs/greenput exists (ADR 0008 P1 to P5c), and the E8 and E11 briefs already name it as their home. What is left in this brief is moving reusable parts out of apps/greenput-platform/workspace, which is ADR 0008 P7 and needs its own ADR first. T54 stays in Backlog until that ADR exists.

## Users

Every app that is Built on GreenPut with BaseNative; CAO and SEM; authors of the E8 consent and E11 email-subscribe briefs.

## Outcome

`libs/greenput` exists as the GreenPut framework library, reusable by every app. It is the implementation home for lead flows, the consent ledger and CMP, email subscribe, and billing and hosting IaC. It builds on `libs/basenative` wherever it can (UI components, theme, forms, runtime, auth helpers). Dependencies run one way only: greenput → basenative, never the reverse. GreenPut's deployable apps stay under `apps/greenput/<subdomain>`. E8 and E11 briefs point here as their home.

## Scope

In: creating `libs/greenput`, moving reusable framework packages out of `apps/greenput-platform/workspace` as a path-only change, wiring Nx/`package.json` names under a `@greenput/*` (or equivalent) scope, pointing the E8 and E11 briefs at this library, and adding an Nx module-boundary lint with tags `scope:basenative` and `scope:greenput` so dependencies run only greenput → basenative. Out: rewriting those features (they stay planned in E8 and E11). Out: reimplementing UI primitives that BaseNative already has (any gap becomes a BaseNative card first). Out: moving the deployable API, platform, marketing and tenant apps (F27). Out: live Worker, route, binding or Doppler changes (F29).

## Acceptance criteria

- [ ] `libs/greenput` is in the repo and listed in the F26 ADR as the GreenPut framework root, next to `libs/basenative`.
- [ ] Reusable lead-flow, consent, email-subscribe, billing and hosting-IaC packages have moved here from `greenput-platform/workspace`. Deployable apps remain under `apps/greenput/<subdomain>`.
- [ ] The move is path-only: a CI check confirms no live Worker, route, binding, D1 or Doppler values changed.
- [ ] E8 consent briefs (duganlabs F17, F18; greenput F7, F13) and E11 email-subscribe briefs (greenput F19–F21; duganlabs F23, F24) name `libs/greenput` as their implementation home.
- [ ] `libs/greenput` builds on `libs/basenative` wherever it can (UI components, theme, forms, runtime, auth helpers). Dependencies run one way only: greenput → basenative, never the reverse.
- [ ] An Nx module-boundary lint with tags `scope:basenative` and `scope:greenput` enforces that direction. CI fails if basenative (or any `scope:basenative` project) imports greenput.
- [ ] GreenPut reimplements no UI primitive that BaseNative already has. Any gap becomes a BaseNative card first, then GreenPut consumes it.
- [ ] Rollback is `git revert` of the move PR.

## Metrics

Apps that depend on `libs/greenput` instead of reaching into `greenput-platform/workspace` (target: every domain on the E11 rollout).

## Links

- Epic: pm/EPICS.md
- Depends on: F26; `libs/basenative` (T40); `apps/greenput-platform/workspace`; E8, E11; F28 for the Nx lint hook.
