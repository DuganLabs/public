# PendingBusiness — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

- T4 — TPM pass: next briefs from content.json and the README/PRD
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini

## Ready

- T2 — Move the owner hub from the apex /app to private.pendingbusiness.com
  - brief: F2
  - epic: E3
- T3 — Serve /owner/pm on private.pendingbusiness.com under the shared /owner* hub (CHI-29)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - decision: Chief, 2026-12-05

## In Progress

## Review

- T5 — Apex shows "PendingBusiness. Private." plus sign-in
  - brief: F3
  - roadmap: R4
  - size: S
  - why: Remove the invitation lead form so the apex shows the brand line and sign-in.
  - decision: Chief, 2026-12-05
  - last: in_progress -> review by sem 2026-12-05 (PR open for CDO visual QA)
  - pr: https://github.com/DuganLabs/public/pull/123

## Done

- T1 — Apply the Dec 5 brand sheet (name, description, colors, OG, favicon, draft mark)
  - brief: F1
  - epic: E2
  - pr: https://github.com/DuganLabs/public/pull/84
