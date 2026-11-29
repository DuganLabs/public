# Reusable workflows (retired)

The six `reusable-*.yml` workflows (ci, cf-deploy, cf-worker-deploy, d1-migrate,
bundle-size, lighthouse) moved here from `DuganLabs/.github` on 2026-11-26 and were
deleted on 2026-11-28 with the owner's approval: nothing called them. A scan of every
DuganLabs repo's workflows found zero callers of `DuganLabs/public/.github/workflows/reusable-*`.

Deploys go through `tools/deploy/` (build once, deploy the same artifact) and the
per-product workflows in `.github/workflows/`. Restore any of them from git history
(`git show f13505c0:.github/workflows/reusable-<name>.yml`) if a product needs a thin caller.

Legacy note: DuganLabs/warrendugan, BaseNative, t4bs and canon still reference
`DuganLabs/.github/.github/workflows/{cf-deploy,cf-worker-deploy,d1-migrate,lighthouse}.yml`,
which no longer exist there either; those callers were already broken before this change.
