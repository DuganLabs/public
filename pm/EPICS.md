# DuganLabs epics

Cross-app work, hand-written. App cards and briefs join an epic with `epic: E#`. `node tools/pm/sync.mjs` rolls them into the root BOARD.md. Same lifecycle states as everything else in libs/pm.

## Epics

- [in_progress] E1 — Product board and feature briefs on every app (libs/pm)
  - apps: all
  - why: Every app gets a product manager and a project manager, in code and as agents, on BaseNative.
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
