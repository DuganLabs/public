# BaseNative framework (apps/basenative-framework)

(`apps/basenative` is the basenative.com coming-soon site Worker; this is the framework.)

BaseNative's own Nx/pnpm/changesets workspace lives in `workspace/`, imported with
history from DuganLabs/BaseNative. Root Nx ignores it (`.nxignore`) and sees only
this wrapper `project.json`.

- Framework packages and tokens: see the [workspace guide](workspace/README.md)
  and [design contract](workspace/DESIGN.md).
- `--bn-*` is retired. Use the category-first names in the [token guide](workspace/DESIGN.md#tokens).
- CI and releases: see the [repository release policy](../../standards/ci.md)
  and the dispatch inputs for [Pages](../../.github/workflows/basenative.yml)
  and [npm](../../.github/workflows/basenative-release.yml).
