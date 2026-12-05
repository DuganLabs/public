# F27 — Directory moves: one directory per product, as pure path moves

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +2
- epic: E12
- cards: T40, T41, T42, T43, T44, T45, T46
- priority: P1
- size: L
- after: F26, F28
- source: Chief, 2026-12-05 (the owner's direction: one directory per product)
- prs: 

## Problem

The product pairs (greenput + greenput-platform, duganlabs + duganlabs-private, pendingbusiness + pendingbusiness-app, t4bs + t4bs-game, warrendugan + warrendugan-private, and basenative + basenative-framework) need to move under one directory each, without touching anything live.

## Users

Every agent and human working in the repo.

## Outcome

Every product lives at `apps/<product>/` with `site/`, `private/` or `app/` or `platform/`, and `pm/` subfolders. Libraries live under `libs/`. No Worker, route, binding, D1, Doppler config or secret name changes.

## Scope

In: `git mv` per product in one PR each (one card per pair plus one for single-site products), updates to in-repo paths only (project.json roots, deploy.json `config` paths, workflow `paths:` filters, tsconfig and pnpm-workspace globs, docs links), and regenerating repo-index and pm sync.
Out: any live rename (F29).

## Acceptance criteria

- [ ] Each move PR changes paths only. A CI check confirms no `name =`, `service =`, `binding =`, `database_name`/`database_id`, route or Doppler config value changed in any wrangler.toml, deploy.json or doppler.yaml.
- [ ] `pnpm repo-index --check`, `node tools/pm/sync.mjs --check` and the full CI pass on each PR.
- [ ] A deploy dry run (`tools/deploy/build-worker.mjs` for each moved app) produces byte-identical Worker bundles before and after the move.
- [ ] Order: basenative-framework to libs (no deploys), then greenput, duganlabs, pendingbusiness, t4bs, warrendugan, then the single-site products.
- [ ] Rollback is `git revert` of the move PR, and nothing live needs undoing.

## Metrics

Products under one directory (target: all), and live-state diffs in move PRs (target 0).

## Links

- Epic: pm/EPICS.md
- Depends on: F26, F28; `.github/workflows/*.yml` path filters (greenput.yml has the most), each app's deploy.json `config` path, pnpm-workspace.yaml.
