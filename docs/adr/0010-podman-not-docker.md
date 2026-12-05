# ADR 0010 — Podman, not Docker

- Status: Accepted
- Date: 2026-11-01

## Context

This is a toolchain decision for local container and language tooling. This repo does not contain a merging PR that records it.

## Decision

On 2026-11-01, Docker Desktop was dropped on the Mac mini in favor of native Homebrew node, pnpm, and git, with Podman for any containers. Podman remains the container runtime. On 2026-11-28 the idle Podman VM was stopped with approval and an idle-stop agent was added; the machine and images were kept.

## Consequences

- Container commands and CI-adjacent local work should use Podman, not Docker.
- Language and package tooling should use Homebrew node, pnpm, and git.

## Links

- Chief, relaying Warren: toolchain decision of 2026-11-01
- Chief log, 2026-11-28 6:53 PM PT
