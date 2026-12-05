# ADR 0008 — Nx monorepo on Cloudflare Workers

- Status: Accepted
- Date: 2026-11-26

## Context

DuganLabs needed a single home for every domain, shared libraries, standards, CI, deploy, and Cloudflare infra, instead of a set of standalone repos.

## Decision

This repository is an Nx + pnpm monorepo. Each domain lives under `apps/<domain>`, shared code under `libs/`, and tooling under `tools/`. Sites and APIs deploy as Cloudflare Workers (Cloudflare Pages is used where a product already ran on Pages, such as the T4BS game).

## Consequences

- One CI, deploy, and standards path applies across domains.
- App identity is an Nx `project.json`; coming-soon sites share the kit in `libs/coming-soon`.
- Using Nx is existing practice in this monorepo. The rationale for choosing Nx over other monorepo tools was not recorded.

## Links

- [PR #38](https://github.com/DuganLabs/public/pull/38) (Monorepo Phase 2: apps, leads store, CI, standards)
- [ADR 0007](0007-public-monorepo-control-plane.md)
- Chief log, 2026-11-26 11:22 AM PT: monorepo plan from Warren t314u / t315u
