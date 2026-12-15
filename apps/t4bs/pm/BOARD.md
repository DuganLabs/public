# T4BS — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

- T7 — Unify game login with the shared /owner passkey (see pendingbusiness/F5)
  - epic: E3
  - see: pendingbusiness/F5
  - priority: P2
  - after: T5
  - source: Chief, 2026-12-05

## Ready

- T5 — T4BS landing keeps the email signup as the primary action, with a "Sign in and play" link to private.t4bs.com
  - brief: F3
  - roadmap: R4
  - epic: E14
  - priority: P0
  - size: S
  - why: Re-scoped 2026-12-14 (SEM triage): the landing keeps the E14 email signup (primary action, button "Notify me") and gains a secondary "Sign in and play" link. CDO design ACs attached 2026-12-14.
  - source: SEM triage, 2026-12-14
  - decision: Chief, 2026-12-05

## In Progress

- T6 — Private T4BS brand shell (see pendingbusiness/F4)
  - epic: E6
  - see: pendingbusiness/F4
  - priority: P1
  - size: M
  - lane: sem
  - source: CDO design audit, 2026-12-05
  - pr: https://github.com/DuganLabs/public/pull/235
  - last: accepted -> in_progress by sem 2026-12-14 (pr opened)

## Review

## Done

- T3 — Serve /owner/pm on private.t4bs.com under the shared /owner* hub (CHI-29)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - decision: Chief, 2026-12-05
  - pr: https://github.com/DuganLabs/public/pull/131
  - last: review -> done by sem 2026-12-15 (CDO re-QA 2026-12-14 PASS (live tokens equal deriveTheme on main; 64 pairs >= 4.5:1, live minimum 4.51))
- T2 — Move the owner hub from the apex /app to private.t4bs.com
  - brief: F2
  - epic: E3
  - pr: https://github.com/DuganLabs/public/pull/86
  - last: accepted -> in_progress -> review -> done by sem 2026-12-14 (#86 merged 9f93b8f, hub at /owner in #100; t4bs.com/app 301 to private.t4bs.com/owner)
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
