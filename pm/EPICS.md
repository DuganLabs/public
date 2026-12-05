# DuganLabs epics

Cross-app work, hand-written. App cards and briefs join an epic with `epic: E#`. `node tools/pm/sync.mjs` rolls them into the root BOARD.md. Same lifecycle states as everything else in libs/pm.

## Epics

- [in_progress] E1 — Product board and feature briefs on every app (libs/pm)
  - apps: all
  - why: Every app gets a TPM and a SEM, in code and as agents, on BaseNative.
  - doc: docs/agentic/pm.md
- [review] E2 — Dec 5 brand sheet on all 11 sites
  - apps: all
  - prs: https://github.com/DuganLabs/public/pull/84, https://github.com/DuganLabs/public/pull/85, https://github.com/DuganLabs/public/pull/89
- [in_progress] E3 — Owner area only on private.<domain>, behind the shared passkey login
  - apps: all
  - why: private.<domain> is the only owner area; nothing private lives on the apex. PendingBusiness and T4BS still keep the apex hub.
  - prs: https://github.com/DuganLabs/public/pull/78, https://github.com/DuganLabs/public/pull/86
- [proposed] E4 — Per-page Open Graph cards on the branded template
  - apps: all
  - why: The brand sheet asks for per-page, auto-generated OG titles; today only the home and privacy pages have cards (ogPath in libs/coming-soon/src/render.js).
- [accepted] E5 — PM platform phase 2
  - apps: all
  - why: Serve /pm on every domain app that does not have it, roll every board up at private.duganlabs.com/pm, run the TPM and SEM on local Ollama, let the owner write through pull requests, stamp pr: on merge, and seed PM files from new-app.
  - doc: docs/agentic/pm.md
- [proposed] E6 — Design baseline
  - apps: all
  - why: Dec 5 CDO design audit. Standard design acceptance criteria, the brand shell on the separate PendingBusiness and T4BS owner apps, BaseNative dogfood, light-mode fill contrast, favicon ICO fallback, a visual QA gate, the hidden WebAuthn name, docs and component-count drift, and per-page OG cards (also epic E4). Logo marks are warrenmd/F3 on epic E2 (PR #113): Chief decided small-size glyphs, so this epic does not refile that work as blocked.
  - source: CDO design audit, 2026-12-05

- [proposed] E7 — Org usage, local models, and cost plan
  - apps: duganlabs
  - why: Put a verified cost breakdown on the duganlabs board: subscription and plan limits, local model memory, OpenRouter suggestions (declined for now), monthly cost scenarios, and the usage-tracking gaps.
  - source: Owner request, 2026-12-05

