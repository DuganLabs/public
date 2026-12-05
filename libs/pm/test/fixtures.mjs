// Shared PM fixtures for the libs/pm tests (no test registrations here).
export const product = `# Demo — product

## Vision

Make demos easy.

## Personas

- **Owner**: Decides what's next.

## Roadmap

- [accepted] R1 — Ship the thing
  - horizon: now
  - why: Because.

## Metrics

- [accepted] K1 — Signups
  - source: dl-leads D1

## Links

- Free text stays.
`;
export const board = `# Demo — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use \`node tools/pm/agent.mjs\`. Rolled up into the root BOARD.md.

## Backlog

- T4 — Idea card
  - state: idea

## Ready

- T1 — Build it
  - brief: F1
  - roadmap: R1

## In Progress

- T3 — Stuck
  - state: blocked

## Review

- T2 — Test it
  - brief: F1

## Done

- T5 — Shipped
  - pr: https://github.com/DuganLabs/public/pull/1
`;
export const brief = `# F1 — Thing

- status: accepted
- owner: tpm
- tier: 0
- worker: SEM +1
- cards: T1, T2
- prs: 

## Problem

No thing.

## Users

Owner.

## Outcome

Thing exists.

## Scope

In: thing.
Out: other.

## Acceptance criteria

- [x] Half done
- [ ] Not yet

## Metrics

none

## Links
`;
