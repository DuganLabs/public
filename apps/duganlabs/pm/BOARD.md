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
- T14 — Subscription and plan limits
  - brief: F12
  - epic: E7
  - roadmap: R4
  - size: M
  - why: Verified service, plan, limit, and usage table, including weekly shares and stop rules.
- T15 — Local model memory usage
  - brief: F13
  - epic: E7
  - roadmap: R4
  - size: M
  - why: Live Tower and Mac mini Ollama and GPU snapshot, plus the 16-task eval.
- T16 — OpenRouter model suggestions
  - brief: F14
  - epic: E7
  - roadmap: R4
  - size: S
  - why: Tier 2 allow-list with Dec 5 live prices. Budget declined; option for later.
- T17 — OpenRouter cost breakdown
  - brief: F15
  - epic: E7
  - roadmap: R4
  - size: M
  - why: Scenarios A, B, and C, Nov 26 to Dec 5 estimate, and assumptions.
- T18 — Usage tracking that needs connecting
  - brief: F16
  - epic: E7
  - roadmap: R4
  - size: S
  - why: Read-only meters still disconnected (key credits, Mini Hermes, daily pool, Actions, Nx).
- T19 — Shared consent management platform package
  - brief: F17
  - epic: E8
  - priority: P0
- T20 — Consent Mode v2 signals and region-aware defaults
  - brief: F18
  - epic: E8
  - priority: P0
- T21 — GTM container as code with shared base and per-app overrides
  - brief: F19
  - epic: E10
  - priority: P1
- T22 — GTM CI: validate, diff, publish; dev, stg, prd
  - brief: F20
  - epic: E10
  - priority: P1
- T23 — Shared consent and GTM loader package
  - brief: F21
  - epic: E10
  - priority: P1
- T24 — GTM drift detection
  - brief: F22
  - epic: E10
  - priority: P2

## Ready

- T4 — Serve /pm from the duganlabs Worker (pmUpstream behind createPrivateGate)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
- T6 — Serve /pm on the other 10 domain apps
  - brief: F4
  - epic: E5
  - roadmap: R3
  - size: L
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
- T10 — CI sets pr when the merged PR names the item
  - brief: F8
  - epic: E5
  - roadmap: R3
  - size: S
  - lane: openclaw@mini

## In Progress

## Review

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
