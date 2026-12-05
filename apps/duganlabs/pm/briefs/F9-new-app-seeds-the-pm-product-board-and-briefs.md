# F9 — new-app seeds the PM product, board, and briefs

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R3
- epic: E5
- cards: T11
- prs: 
- source: SEM request, 2026-12-05

## Problem

`node tools/scripts/new-app.mjs <domain>` writes content.json, src/index.js, wrangler.toml, deploy.json, project.json, and package.json. It does not create a pm/ directory. `node tools/pm/seed.mjs` writes product.md from content.json, a BOARD.md, and an empty briefs/ directory, and it never overwrites, but new-app does not call it. project.md was removed when the kanban replaced it; the board file is BOARD.md.

## Users

Whoever scaffolds the next domain. The TPM, who then writes briefs into the seeded folder.

## Outcome

A domain created with new-app.mjs starts with product.md, BOARD.md, and a briefs directory. The files lint. A second run does not overwrite them.

## Scope

In: tools/scripts/new-app.mjs calling the existing seed (tools/pm/seed.mjs) for the new app.
Out: wiring /pm on that Worker (F4). Out: writing a feature brief. The seeded briefs/ directory stays empty. Out: bringing project.md back.

## Acceptance criteria

- [ ] `node tools/scripts/new-app.mjs example.com` creates apps/example/pm/product.md, apps/example/pm/BOARD.md, and apps/example/pm/briefs/ (including the .gitkeep seed.mjs writes). It does not create apps/example/pm/project.md.
- [ ] product.md vision comes from content.json. The default new-app content has status coming-soon and todo true, and no headline or idea, so the vision line is `todo` and no product claims are added. When headline and idea are present, the vision is those sentences, as seedProduct already joins them.
- [ ] BOARD.md round-trips through serializeBoard. It contains T1, "Serve /pm from the example Worker (pmUpstream behind createPrivateGate)", in Ready, with epic E1, roadmap R2, and size S. It contains T2, "First TPM pass: briefs from content.json and the README/PRD", in Backlog, with epic E1, roadmap R2, and size S.
- [ ] Running new-app.mjs again on the same domain does not overwrite product.md, BOARD.md, briefs/, or content.json.
- [ ] `node tools/pm/sync.mjs` exits 0 with the new app included. The seeded roadmap R2 and epic E1 both exist, so those refs lint.

## Metrics

none

## Links

- tools/scripts/new-app.mjs
- tools/pm/seed.mjs
- libs/pm/templates/brief.md
- docs/agentic/pm.md
