# PendingBusiness — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

- T7 — Unify app login with the shared /owner passkey
  - brief: F5
  - epic: E3
  - roadmap: R2
  - priority: P2
  - after: T5
  - source: Chief, 2026-12-05
- T8 — Re-wrap Plaid KEKs into Doppler
  - brief: F6
  - priority: P3
  - after: T5, T7
  - source: CTO per Chief, 2026-12-05
  - decision: Chief, 2026-12-05 (no Worker rename; low priority; after T5 and T7)
- T9 — Retire POST /api/waitlist on the PendingBusiness app; the waitlist runs through the GreenPut signup flow
  - brief: F7
  - epic: E14
  - priority: P2
  - size: S
  - after: greenput/T22, greenput/T31, duganlabs/T31
  - source: SEM triage, 2026-12-14 (F24 PendingBusiness waitlist criterion)
  - why: post-customers (Warren's call via Chief, 2026-12-14 6:22 PM PT: foundation first; this only matters once there are customers). Sequenced after greenput T22 and T31.

## Ready

- T5 — Apex shows "PendingBusiness. Private.", keeps the email signup and links sign-in to private.pendingbusiness.com
  - brief: F3
  - roadmap: R4
  - epic: E14
  - priority: P0
  - size: S
  - why: Re-scoped 2026-12-14 (SEM triage): the apex keeps the E14 email signup (primary action, button "Notify me") and gains a secondary "Sign in" link. CDO design ACs attached 2026-12-14.
  - source: SEM triage, 2026-12-14
  - decision: Chief, 2026-12-05
- T10 — Private PendingBusiness shell follows the pendingbusiness brand block: primary #475569, theme-color #475569 light / #1b1f25 dark
  - brief: F8
  - epic: E6
  - priority: P2
  - size: S
  - after: pendingbusiness/T6
  - source: CDO QA of pendingbusiness/T6, relayed by SEM, 2026-12-14
  - why: Follow-up to T6, which stays in Review. The CDO's decision is the design AC. Skip link and canonical fixes stay inside T6.

## In Progress

## Review


## Done

- T6 — Private PendingBusiness and T4BS brand shell
  - brief: F4
  - epic: E6
  - priority: P1
  - size: M
  - lane: sem
  - source: CDO design audit, 2026-12-05
  - pr: https://github.com/DuganLabs/public/pull/197, https://github.com/DuganLabs/public/pull/225
  - last: review -> done by sem 2026-12-15 (CDO re-QA 2026-12-14 PASS, #225: skip link is the first Tab stop on all 6 pages and jumps to main#main; /login canonical and og:url correct)
- T3 — Serve /owner/pm on private.pendingbusiness.com under the shared /owner* hub (CHI-29)
  - epic: E1
  - roadmap: R3
  - size: S
  - lane: openclaw@mini
  - decision: Chief, 2026-12-05
  - pr: https://github.com/DuganLabs/public/pull/131
  - last: review -> done by sem 2026-12-15 (CDO re-QA 2026-12-14 PASS (live tokens equal deriveTheme on main; 64 pairs >= 4.5:1, live minimum 4.51))
- T2 — Move the owner hub from the apex /app to private.pendingbusiness.com
  - brief: F2
  - epic: E3
  - pr: https://github.com/DuganLabs/public/pull/86
  - last: accepted -> in_progress -> review -> done by sem 2026-12-14 (#86 merged 9f93b8f, hub at /owner in #100; pendingbusiness.com/app 301 to private.pendingbusiness.com/owner)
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
