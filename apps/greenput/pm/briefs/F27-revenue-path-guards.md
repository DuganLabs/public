# F27 — Guards: protected paths, gemma4 default, usage ledger, dedup and spam flags

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- epic: E13
- cards: T29
- priority: P0
- size: M
- after: none (runs alongside F23)
- source: Chief, 2026-12-05 (the owner's revenue-first plan)
- prs: 

## Problem

The revenue path must not break protected code, overspend on models or count junk leads.

## Users

GreenPut owner, CAO, SEM.

## Outcome

The revenue work runs behind four guards: a protected-paths gate, `gemma4` as the default model, a usage ledger, and dedup and spam flags on leads.

## Scope

In: the protected-paths gate, `gemma4` as the default local model for this work, a usage ledger, and dedup and spam flags on leads.
Out: the full consent platform (E8, deferred), TCPA tooling (E9, deferred).

## Acceptance criteria

- [ ] A protected-paths gate in CI fails a PR that touches a protected path without the required approval; the list of protected paths lives in the repo.
- [ ] `gemma4` is the default model for agent work on this epic unless a brief justifies a higher tier.
- [ ] A usage ledger records model and usage per run for this epic, with no secrets or PII.
- [ ] Duplicate leads (same contact within a window) are flagged and not routed twice; spam (failed Turnstile or other spam signals) is flagged and never routed or billed.
- [ ] Tests cover each guard.

## Metrics

Blocked protected-path changes, share of runs on `gemma4`, duplicate and spam leads flagged (sources: CI, the usage ledger, D1 lead flags).

## Links

- Epic: pm/EPICS.md (E13)
- Tier 3: cross-cutting guardrails that need judgment (brief-dispatch-policy rule 2).
