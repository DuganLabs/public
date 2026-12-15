# F32 — Retire libs/coming-soon and repoint the tooling (ADR 0008 P6)

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- cards: T57, T62
- prs: 
- epic: E14
- priority: P0
- size: M
- after: F31
- source: Chief, 2026-12-14 (Warren: GreenPut foundation first; ADR 0008)

## Problem

libs/coming-soon is now a 33-line shim: `src/index.js` re-exports BaseNative and GreenPut (createTenant is exported as createSite), and its remaining files are one-line re-exports. All 11 sites are on createTenant (F31 done), but these still import or point at it (found by grep on 2026-12-14):

- libs/pm: `src/mount.js`, `src/handler.js` and `src/page.js` import `@duganlabs/coming-soon` (and its `/brand`, `/render`, `/escape`, `/logo` subpaths), `package.json` depends on it, and `test/handler.test.mjs` imports it.
- `apps/duganlabs/private/worker/index.js` imports `../../../../libs/coming-soon/src/access.js` by relative path.
- `tools/brand/{lib,preview,shots,small-marks}.mjs` import `libs/coming-soon/src/{brand,logo,index}.js`.
- `tools/nx/coming-soon-site.js` lists `libs/coming-soon/src/content.js` as a check input (and nx.json loads the plugin).
- `tools/pm/verify-t7-tokens.mjs`, `verify-t8-components.mjs`, `verify-t9-upgrade.mjs` and `verify-t25-turnstile.mjs` read libs/coming-soon paths.
- `tools/repo-index/build.mjs` still describes libs/coming-soon as the site kit; AGENTS.md and docs/agentic/pm.md list it.
- The parity snapshot guard for all 11 sites (`libs/coming-soon/test/parity.test.mjs`, `parity.snapshots.json`) and `brand`, `gate`, `shims` and `site` tests live only in libs/coming-soon.

Until these move, new code can still be written against the old kit.

## Users

CAO and SEM, and every future micro-site.

## Outcome

Nothing imports libs/coming-soon, its guard tests live in libs/basenative or libs/greenput, and the directory is gone.

## Scope

In, card T57 (repoint, libs/coming-soon still present): libs/pm imports from `@duganlabs/basenative` (UI, auth, gate) and `@duganlabs/greenput` (tenant), keeping libs/pm free of any GreenPut import it does not need; the duganlabs private Worker import; tools/brand; the Nx plugin input; the tools/pm verify scripts (repoint or retire, with a line in the PR saying which).
In, card T62 (delete, after T57 merges): delete libs/coming-soon; move parity, brand, gate, shims and site tests with their snapshots to the library that owns the code; drop the `coming-soon` Nx project and its `implicitDependencies` entries; update tools/repo-index/build.mjs, AGENTS.md, docs/agentic/pm.md and ADR 0008 (P6 done); regenerate repo-index.
Deferred from T57 to T62 (TPM, 2026-12-14, after #210 merged and T57 moved to Done in #220): T62 owns the work T57's AC3 left open. The 11-site parity snapshot test and the brand, gate, shims and site tests run in CI from their new home, with the same snapshot values. The remaining libs/coming-soon references are removed from tools/pm/verify-t7-tokens.mjs, verify-t8-components.mjs, verify-t9-upgrade.mjs and verify-t25-turnstile.mjs, from the tools/repo-index/build.mjs description, from AGENTS.md and from the docs. T57's AC5 was accepted as met differently: the unminified wrangler dry-run bundles are byte-identical for all 12 workers and the token counts match; the minified build-worker output differs only because esbuild renames locals when the module graph changes.
Out: the live Worker renames (F29); the P7 convergence (separate ADR); comment-only wording in each wrangler.toml (protected path `**/wrangler.*`, left for a later approved sweep); history lines in product.md files; `apps/greenput-platform/workspace/**` verification scripts (P7 territory).
Tier 3 (not 0 or 1) because the repoint spans libs/pm exports, tests and snapshots and needs judgment about which library owns each symbol.

## Acceptance criteria

- [ ] `grep -rn "@duganlabs/coming-soon\|libs/coming-soon"` finds nothing in code, tooling, tests, package.json files or docs, except wrangler.toml comments, product.md history lines, apps/greenput-platform/workspace/** and ADR 0008's history.
- [ ] T57 and T62 are separate PRs; after T57 alone, every site still builds and the parity test still passes unchanged.
- [ ] The 11-site parity snapshot test and the brand, gate, shims and site tests still run in CI from their new home, with the same snapshot values (no `UPDATE_SNAPSHOTS` rewrite of unrelated sites). This is T62's, deferred from T57.
- [ ] `nx affected -t check test build`, the Signup synthetic and `node tools/pm/sync.mjs --check` pass in CI, and `pnpm repo-index --check` is clean.
- [ ] Every site builds to byte-identical output (`tools/deploy/build-worker.mjs` before and after), and no other change is mixed in. For T57 this was accepted as: unminified bundles byte-identical, plus matching token counts.
- [ ] libs/basenative never imports libs/greenput (the existing boundary check stays green).
- [ ] If .github/workflows changes, the PR lists it as a protected path.

## Metrics

Imports of libs/coming-soon: from the 2026-12-14 count (libs/pm 3 files plus package.json, 1 Worker, 4 brand tools, 1 Nx plugin) to 0.

## Links

- docs/adr/0008-basenative-greenput-boundary.md
- libs/coming-soon/src/index.js, libs/coming-soon/package.json
- duganlabs F31 (done), F33
