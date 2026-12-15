# F27 — Directory moves: one directory per product, as pure path moves

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +2
- epic: E12
- cards: T40, T41, T42, T43, T44, T45, T46
- priority: P1
- size: L
- after: F26, F28, F30
- source: Chief, 2026-12-05 (the owner's direction: paths mirror URLs, www for the apex, no TLD in folder names)
- prs: 

## Problem

The product pairs need to move under one domain-stem directory each, with `www` for the apex and `private` for the private app, without touching anything live. Libraries and the leads Worker still sit under apps/.

Status 2026-12-14: the duganlabs pair (T42) and the leads half of T40 are done on main by #141. The basenative-framework half of T40 and the greenput-platform parts wait on the F26 ADR (T39) because of the libs/basenative name collision and ADR 0008 P7.

## Users

Every agent and human working in the repo.

## Outcome

Site code lives at `apps/<domain-stem>/<subdomain>` with no TLD in the folder name (`www` for the apex, `private` for `private.<domain>`). Each domain's board is at `apps/<domain-stem>/pm`. Framework libraries are `libs/basenative` and `libs/greenput` (F30). The leads Worker is at `services/leads`. No Worker, route, binding, D1, Doppler config or secret name changes.

## Scope

In: `git mv` per product in one PR each (one card per pair plus one for single-site products, plus the library and leads moves), updates to in-repo paths only (project.json roots, deploy.json `config` paths, workflow `paths:` filters, tsconfig and pnpm-workspace globs, docs links), and regenerating repo-index and pm sync.
Out: any live rename (F29).

## Acceptance criteria

- [ ] Each move PR changes paths only. A CI check confirms no `name =`, `service =`, `binding =`, `database_name`/`database_id`, route or Doppler config value changed in any wrangler.toml, deploy.json or doppler.yaml.
- [ ] `pnpm repo-index --check`, `node tools/pm/sync.mjs --check` and the full CI pass on each PR.
- [ ] A deploy dry run (`tools/deploy/build-worker.mjs` for each moved app) produces byte-identical Worker bundles before and after the move.
- [ ] Order: basenative-framework to `libs/basenative` and leads to `services/leads` (no public routes), then create `libs/greenput` and move reusable framework parts out of `greenput-platform/workspace` (F30), then GreenPut deployable apps to `apps/greenput/<subdomain>` and the coming-soon site to `apps/greenput/www`, then duganlabs (`www` + `private`), pendingbusiness (`www` + `private`), t4bs (`www` + `private`), warrendugan (`www` + `private`), then the single-site products to `apps/<stem>/www`.
- [ ] Rollback is `git revert` of the move PR, and nothing live needs undoing.

## Metrics

Products under one domain-stem directory (target: all), and live-state diffs in move PRs (target 0).

## Links

- Epic: pm/EPICS.md
- Depends on: F26, F28, F30; `.github/workflows/*.yml` path filters (greenput.yml has the most), each app's deploy.json `config` path, pnpm-workspace.yaml.
