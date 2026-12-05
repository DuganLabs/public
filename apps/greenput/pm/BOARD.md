# GreenPut — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

- T4 — TPM pass: next briefs from content.json and the README/PRD
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
- T8 — Admin page on private.greenput.com
  - brief: F6
  - epic: E3
  - priority: medium
  - source: CTO per Chief, 2026-12-05

## Ready

- T3 — Serve /pm from the greenput Worker (pmUpstream behind createPrivateGate)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini

## In Progress

## Review

## Done

- T1 — Apply the Dec 5 brand sheet (name, description, colors, OG, favicon, draft mark)
  - brief: F1
  - epic: E2
  - pr: https://github.com/DuganLabs/public/pull/84
- T2 — Owner area served only on private.greenput.com
  - brief: F2
  - epic: E3
  - pr: https://github.com/DuganLabs/public/pull/78
- T5 — Consumer login, portal, and live WebRTC chat
  - brief: F3
  - roadmap: R4
  - pr: https://github.com/DuganLabs/public/pull/61
  - decision: Chief, 2026-12-05
- T6 — Email verification and Twilio Verify recovery
  - brief: F4
  - roadmap: R5
  - pr: https://github.com/DuganLabs/public/pull/62
  - decision: Chief, 2026-12-05
- T7 — Unified consumer identity
  - brief: F5
  - roadmap: R6
  - pr: https://github.com/DuganLabs/public/pull/63
  - decision: Chief, 2026-12-05
