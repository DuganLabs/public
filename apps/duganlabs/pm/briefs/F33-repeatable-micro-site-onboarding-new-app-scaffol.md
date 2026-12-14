# F33 — Repeatable micro-site onboarding: new-app scaffolds a GreenPut and BaseNative tenant site

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- cards: T58
- prs: https://github.com/DuganLabs/public/pull/182
- epic: E14
- priority: P0
- size: M
- after: F27
- source: Chief, 2026-12-14 (Warren: GreenPut foundation first; ADR 0008)

## Problem

Each new domain (boxsized, theduganhouse and others) took a hand-built site. new-app.mjs seeds the old coming-soon kit, the board and the PM files, but not a tenant on libs/greenput, the shared email signup (E11) or the signup synthetic entry.

## Users

The owner and CAO, adding a micro-site in one pass, and SEM, who tracks it from one seeded board.

## Outcome

One command creates a working micro-site that uses createTenant, the footer credit, the GreenPut signup flow, a PM board and the synthetic check, with a checklist for the steps that touch live state.

## Scope

In: update tools/scripts/new-app.mjs to scaffold content.json (tenant contract), src/index.js on createTenant, project.json, deploy.json, a seeded pm/ board and an entry in the signup synthetic matrix; print a checklist of the live steps (DNS, Worker route, D1 tenant row, Doppler config) without doing them; document it in AGENTS.md. Out: creating real domains, DNS or secrets.
After F31 and F32, the scaffold follows the new directory layout (F28).

## Acceptance criteria

- [ ] Running new-app with a throwaway name creates a site that builds, passes the tenant contract validator and the boundary check, and the PM sync check, in CI, with no manual edits.
- [ ] The scaffold contains no secrets, no real domain data and no libs/coming-soon import.
- [ ] The printed checklist names every live step and the owner who does it.
- [ ] A test covers the scaffold output, and the throwaway site is removed at the end of the test.
- [ ] AGENTS.md describes the flow in 10 lines or fewer.

## Metrics

Time and manual edits to add a micro-site: target one command and no manual file edits before first deploy.

## Links

- tools/scripts/new-app.mjs
- docs/adr/0008-basenative-greenput-boundary.md
- duganlabs F28
