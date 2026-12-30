# Release Process

BaseNative uses [Changesets](https://github.com/changesets/changesets) for version management. Every public package publishes to **https://registry.npmjs.org**. The generated status is [`docs/package-inventory.md`](package-inventory.md).

## Adding a Changeset

After making a change that affects users:

```bash
pnpm exec changeset
```

Select the affected packages, choose the bump type (patch/minor/major), and write a summary. Do not add a changeset for a release-tooling-only change.

## Docs and demos

The [Pages workflow](../../../../.github/workflows/basenative.yml) verifies changes on pull requests and main. To release the site, the owner runs it from main with `deploy_pages` selected and snapshot generation off. This requires `BASENATIVE_DEPLOY_ENABLED=true`. Verify the deployed commit, the Docs form and the Select example. This job never publishes npm packages.

## npm packages

The [package workflow](../../../../.github/workflows/basenative-release.yml) runs only on an owner dispatch from main with `release_packages` selected and `BASENATIVE_RELEASE_ENABLED=true`. Keep it disabled until the owner has verified the npm trusted publishers.

1. With pending changesets, the workflow prepares `changeset-release/main`. Open the version PR from that branch, review the package versions and merge after checks pass.
2. On a subsequent authorized run with no pending changesets, Changesets calls `node scripts/publish-release.mjs`. Check the registry and provenance for the released versions.

Use repository `DuganLabs/public`, workflow filename `basenative-release.yml` (filename only) and environment `prd` for npm trusted publishing. The owner configures each package in npm settings with interactive 2FA.

Publishing has two lanes:

- **Trusted publishing (OIDC).** Changesets publishes configured packages with provenance.
- **Stage-only bootstrap.** `NPM_BOOTSTRAP_TOKEN` is a granular **stage-only** token. It can run `npm stage publish`. It cannot `npm publish`: a direct publish fails with `EOTP` (the registry asks for 2FA) or `E_STAGE_REQUIRED`. Bypass-2FA tokens are not used. npm removes direct publish with those tokens in January 2027.

The stage lane runs for any package OIDC cannot publish. That is a brand-new package (a trusted publisher can only be added on a package page, and the first publish creates the page) and an existing package that does not have a trusted publisher yet. The script runs `pnpm pack` first, so `workspace:` ranges are rewritten to real versions, checks the packed manifest contains no `workspace:` string, then runs `npm stage publish` on that tarball. The dist-tag matches `pnpm publish`: `latest` for a stable version, and the prerelease identifier (`1.2.3-beta.1` → `beta`) otherwise. A version that is already staged is left staged; the job does not treat that as an error. An E409 that says the version was already published (`Cannot stage previously published version`) is reported as published, not staged. The stage command runs only after a registry read misses that version, and a version OIDC already published is not staged again.

The job succeeds when every publishable package is either on the registry or staged. It fails only on a real error.

Staged versions are not installable. The log lists each staged package and its stage id, then:

```text
Approve at https://www.npmjs.com/settings/warrendugan/staged-packages (Staged Packages) with 2FA.
```

Staging a package that has never existed also publishes a public placeholder, `0.0.0-stage`. The staged version itself stays private until it is approved.

The clean-install smoke test runs against the public registry after a publish. It skips any core package whose version was only staged.
