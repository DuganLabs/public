# CI

`.github/workflows/ci.yml`. The repo is public, so standard runners cost $0.
This replaces the org's Sep 14 manual-only (`workflow_dispatch`) rule **for this repo only**.

- **Triggers:**
  - PRs and pushes to `main`;
  - `workflow_dispatch`;
  - docs-only changes (`*.md` at root, `docs/`, `standards/`) are skipped.
- **verify (one job, one install):**
  - Nx Cloud decision;
  - public-repo guards;
  - gitleaks on the new commits;
  - `node tools/repo-index/build.mjs --check` (`pnpm repo-index --check`) so the committed map stays current;
  - `nx affected -t check test build` against the last green `main` (`nrwl/nx-set-shas`);
  - upload a single `dist-<sha>` artifact.
- **e2e** runs only when a project with an `e2e` target is affected.
- **deploy-staging -> deploy-production:**
  - an affected-only matrix using the same artifact;
  - production waits for the `production` environment approval.
- **audit:** one post-deploy Lighthouse 13.6 job (including Agentic browsing), report-only.

## Local verify (Mac mini / Tower)

Before opening a PR, run the same cheap checks CI will run, including the repo index:

```bash
bash tools/ci/guard.sh
pnpm repo-index --check
pnpm exec nx affected -t check test build
```

Regenerate the index after adding a project, route, secret name, or shared entry point: `pnpm repo-index`.

## Nx Cloud (Team plan: $29/mo with a $29 usage credit; $19 per extra contributor)
A contributor is any **commit author** of a CI pipeline execution, bots included. So:
- The cache is used only when the head commit author equals repo variable
  `NX_CLOUD_AUTHOR_EMAIL` (the owner noreply identity, `23459839+warrendugan@users.noreply.github.com`) **and** the actor is not a `[bot]`.
  Otherwise `NX_NO_CLOUD=true` and the token is never exposed to the step.
- Agents commit as the owner identity (AGENTS.md rule 3).
- Dependabot PRs run without Nx Cloud (local cache only; small, so cheap).
- Docs-only changes do not run CI at all.
- Fork PRs get no secrets, so Nx Cloud is off.
- Not yet connected: `nxCloudId` is added to `nx.json` when Warren approves the plan.

## main is protected

- Nobody pushes to `main`. A repository ruleset requires a pull request and a passing `verify` check; force pushes and deleting `main` are blocked, with no bypass.
- Flow for every change: branch, pull request, all checks green, merge. Agents merge only their own PRs (branch inside this repo, author `warrendugan`); fork and outside-contributor PRs are never merged by agents.
- Docs-only PRs (paths `ci.yml` ignores) get their `verify` from `.github/workflows/docs-verify.yml`. Keep its path list identical to `ci.yml`'s `paths-ignore`.

## PM proof on merge

`.github/workflows/pm-merge.yml`. When a pull request merges to `main` and its body has a line `PM: <app>/<T#|F#>` (a title that starts with that token counts too), this workflow opens one follow-up pull request. That pull request sets `pr:` or `prs:` and runs `node tools/pm/sync.mjs`, then squash-merges once `verify` is green. It does not push to `main`. It uses only `GITHUB_TOKEN`. The follow-up title, body, commit message and diff contain no `PM:` line. The card's column does not change.
