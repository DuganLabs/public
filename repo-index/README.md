# DuganLabs repository index

This directory contains a derived, local source map. The seven generated files
are deliberately not tracked, so concurrent source PRs cannot conflict on the map.

1. Read [AGENTS.md](../AGENTS.md) and the relevant [standards](../standards/README.md).
2. Run `pnpm install --frozen-lockfile` in a fresh checkout, or `pnpm repo-index`
   after source changes. Install regenerates both PM and repository views.
3. Read `repo-index/INDEX.md` for the compact map, then only the relevant detail:
   `apps.md`, `routes.md`, `secrets.md` (names, never values), `basenative.md`,
   `index.json`, or `symbols.tsv`.

`pnpm repo-index --check` validates the current local files against independently
regenerated output and fails on missing, stale, invalid or tracked derived files.
CI generates from the checked-out combined source tree and checks again. Never
stage index output. Source of truth remains project configuration, source files,
and PM cards/briefs; the index is a reading aid, not a release authorization.

No dependencies installed yet? Start with the repo map in AGENTS.md and install
before relying on the complete Nx dependency graph.

## Transition for existing branches

Merge the new main into an isolated branch or worktree. If the only conflicts
are the seven derived files listed above, resolve just those index entries as
removed from Git (use `git rm --cached -- <exact derived path>` for each; do not
reset the working tree or remove source files). Regenerate with `pnpm repo-index`
and verify `pnpm repo-index --check`. The files reappear locally and remain
ignored. A forced add of a derived file fails the guard and CI. Resolve any
other merge conflict normally.
