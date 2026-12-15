# BaseNative — board

Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.

## Backlog

- T14 — Research: LoRA/QLoRA fine-tune of a local model on BaseNative (dataset plan, feasibility run, eval vs base)
  - brief: F10
  - epic: E15
  - priority: P2
  - size: M
  - lane: cao
  - source: Warren, via Chief, 2026-12-14
  - why: Ranks below the GreenPut foundation (E14). No work before the pool resets Wed Dec 16, 1:33 PM PT.
- T10 — Light-mode brand fill contrast
  - brief: F6
  - epic: E6
  - priority: P2
  - size: S
  - lane: sem
  - source: CDO design audit, 2026-12-05
- T11 — Visual QA gate in CI
  - brief: F7
  - epic: E6
  - priority: P2
  - size: M
  - lane: sem
  - source: CDO design audit, 2026-12-05
- T12 — Hidden WebAuthn field accessible name: aria-label="Username (passkey autofill)" on the hidden input in libs/basenative/src/render.js (7 /login pages)
  - brief: F8
  - epic: E6
  - priority: P2
  - size: XS
  - lane: sem
  - source: CDO design audit, 2026-12-05
- T13 — BaseNative docs and component-count consistency
  - brief: F9
  - epic: E6
  - priority: P3
  - size: S
  - lane: cao
  - source: CDO design audit, 2026-12-05

## Ready

- T16 — ensureOnTint steps OKLCH lightness only (hue within ±5°, closes warrendugan/T3 and T15)
  - brief: F12
  - epic: E6
  - priority: P1
  - size: S
  - after: basenative/T15
  - source: CDO QA recheck, Dec 14, 2026, relayed by SEM
  - why: Follow-up to T15: warrendugan/T3 fails in dark mode with OKLCH hue drift of 7.96°, over the 5° gate. The CDO has a local prototype that holds hue within 0.6° at a minimum of 4.50:1. SEM pulls it as soon as it is Ready.
- T7 — Map coming-soon tokens onto BaseNative roles
  - brief: F5
  - epic: E6
  - priority: P1
  - size: S
  - lane: cao
  - source: CDO design audit, 2026-12-05
- T8 — Coming-soon consumes BaseNative tokens and components
  - brief: F5
  - epic: E6
  - priority: P1
  - size: M
  - lane: sem
  - source: CDO design audit, 2026-12-05
- T9 — Upgrade t4bs-game and pendingbusiness-app to BaseNative 3.x
  - brief: F5
  - epic: E6
  - priority: P1
  - size: S
  - lane: sem
  - source: CDO design audit, 2026-12-05

## In Progress

- T3 — Kanban (BOARD.md) and feature briefs on /pm, root BOARD.md rollup
  - brief: F2
  - epic: E1

## Review

- T15 — deriveTheme contrast for the Private pill and status chips (closes the eight /pm Review cards)
  - brief: F11
  - epic: E6
  - priority: P1
  - size: S
  - source: CDO QA of the /pm boards, relayed by SEM, 2026-12-14
  - why: Second in the cross-app Ready order, right after duganlabs/T57: the CDO's diff is ready and one shared fix in deriveTheme (libs/basenative/src/brand.js) unblocks the eight /pm Review cards. Same file as the F6 contrast cards (boxsized/T5, hipowerinc/T7, theduganhouse/T5), so land together or in sequence.
  - note: Reopened: warrendugan dark hue drift 7.96° > 5°; awaiting OKLCH-only ensureOnTint follow-up.
  - pr: https://github.com/DuganLabs/public/pull/218
  - last: done -> review by sem 2026-12-15 (CDO re-QA 2026-12-14: F11 AC needs sign-off on all eight boards; warrendugan/T3 failed on OKLCH hue drift; 7 boards pass)

## Done

- T2 — Serve /pm from the basenative Worker (pmUpstream behind createPrivateGate)
  - brief: F2
  - epic: E1
  - pr: https://github.com/DuganLabs/public/pull/91
  - last: review -> done by sem 2026-12-14 (#91 merged 309fb2c; private /pm 302 to login, apex /pm 404)
- T5 — TPM pass: next briefs from content.json and the README/PRD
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
- T4 — Port Canon SPEC 6.2 (no Unicode glyph as icon) as ds-lint DS010
  - brief: F3
  - pr: https://github.com/DuganLabs/public/pull/83
- T6 — Design ACs in the brief template
  - brief: F4
  - epic: E6
  - priority: P0
  - size: S
  - lane: tpm + cdo
  - source: CDO design audit, 2026-12-05
  - pr: https://github.com/DuganLabs/public/pull/120
