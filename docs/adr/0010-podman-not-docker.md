# ADR 0010 — Podman, not Docker

- Status: Accepted
- Date: 2026-11-28

## Context

Local container work on the Mac mini needs a runtime. This repo does not contain a merging PR that records the choice.

## Decision

Podman (`podman machine`) is the container runtime on the Mac mini, not Docker. On 2026-11-28 the idle Podman VM was stopped with approval and an idle-stop agent was added; the machine and images were kept.

## Consequences

- Container commands and CI-adjacent local work should use Podman.
- The sources do not state a reason for preferring Podman over Docker.

## Links

- Chief log, 2026-11-28 6:53 PM PT
