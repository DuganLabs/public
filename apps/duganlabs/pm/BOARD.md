# DuganLabs — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

- T5 — TPM pass: next briefs from content.json and the README/PRD
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
- T12 — Favicon ICO fallback per color scheme
  - brief: F10
  - epic: E6
  - priority: P2
  - size: S
  - lane: sem
  - source: CDO design audit, 2026-12-05
- T13 — Per-page branded OG cards
  - brief: F11
  - epic: E6
  - priority: P3
  - size: M
  - lane: sem
  - source: CDO design audit, 2026-12-05

## Ready

- T4 — Serve /pm from the duganlabs Worker (pmUpstream behind createPrivateGate)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
- T7 — Portfolio roll-up at private.duganlabs.com/pm
  - brief: F5
  - epic: E5
  - roadmap: R3
  - size: M
  - lane: openclaw@mini
- T8 — Scheduled TPM and SEM loop on local Ollama
  - brief: F6
  - epic: E5
  - roadmap: R3
  - size: M
  - lane: openclaw@mini
- T9 — Owner actions on /pm open a pull request
  - brief: F7
  - epic: E5
  - roadmap: R3
  - size: L
  - lane: openclaw@mini

## In Progress

## Review

- T10 — CI sets pr when the merged PR names the item
  - brief: F8
  - epic: E5
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - last: in_progress -> review by sem 2026-12-05 (implementation in review)
  - pr: https://github.com/DuganLabs/public/pull/134
- T6 — Serve /pm on the other 10 domain apps
  - brief: F4
  - epic: E5
  - roadmap: R3
  - size: L
  - lane: openclaw@mini
  - pr: https://github.com/DuganLabs/public/pull/131
  - last: in_progress -> review by sem 2026-12-05 (pr opened)
- T3 — List only GreenPut and BaseNative as products
  - brief: F3
  - pr: https://github.com/DuganLabs/public/pull/89
- T11 — new-app seeds the PM product, board, and briefs
  - brief: F9
  - epic: E5
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - last: in_progress -> review by sem 2026-12-05 (PR open)
  - pr: https://github.com/DuganLabs/public/pull/127

## Done

- T1 — Apply the Dec 5 brand sheet (name, description, colors, OG, favicon, draft mark)
  - brief: F1
  - epic: E2
  - pr: https://github.com/DuganLabs/public/pull/84
- T2 — Owner area served only on private.duganlabs.com
  - brief: F2
  - epic: E3
  - pr: https://github.com/DuganLabs/public/pull/78
