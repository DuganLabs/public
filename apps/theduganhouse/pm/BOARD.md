# TheDuganHouse — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

## Ready

- T5 — Light-mode brand fill contrast (see basenative/F6)
  - epic: E6
  - see: basenative/F6
  - priority: P2
  - size: S
  - lane: sem
  - source: CDO design audit, 2026-12-05

## In Progress

## Review


## Done

- T3 — Serve /pm from the theduganhouse Worker (pmUpstream behind createPrivateGate)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - pr: https://github.com/DuganLabs/public/pull/131
  - last: review -> done by sem 2026-12-15 (CDO re-QA 2026-12-14 PASS (live tokens equal deriveTheme on main; 64 pairs >= 4.5:1, live minimum 4.51))
- T4 — TPM pass: next briefs from content.json and the README/PRD
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - why: Superseded by the 2026-12-14 grooming pass (TPM). Open a new pass card when briefs need a refresh.
  - state: dropped
- T1 — Apply the Dec 5 brand sheet (name, description, colors, OG, favicon, draft mark)
  - brief: F1
  - epic: E2
  - pr: https://github.com/DuganLabs/public/pull/84
- T2 — Owner area served only on private.theduganhouse.com
  - brief: F2
  - epic: E3
  - pr: https://github.com/DuganLabs/public/pull/86
