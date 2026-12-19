# @duganlabs/gtm: GTM container as code

duganlabs/T21, brief F19. One shared base plus small per-app overrides generate a full Google Tag Manager
container version per opted-in app and environment, deterministically, with mandatory Consent Mode v2 checks.

**GTM is off by default on all 11 live sites.** `apps/` holds no override, so nothing is generated for any live
site. This package makes no GTM API calls and changes no site HTML or CSP. Publishing through the GTM API is
T22 (brief F20); drift detection is T24 (brief F22).

## Layout

| Path | Purpose |
|---|---|
| `base/container.json` | Shared base: variables (`dl - app`, `dl - environment`), the consent triggers, shared tags. |
| `apps/<app>.json` | Override for one app that opted in (`<app>` = its folder under `apps/`). Generated only when it sets `"optIn": true`. |
| `src/generate.js` | Loader, merge, validation, deterministic generator, schema check. |
| `src/cli.js` | CLI: `validate`, `list`, `generate`. |
| `test/` | `node:test` suite and fixtures (`test/fixtures/apps/`). Runs in CI through the Nx `gtm-kit` `test` and `check` targets. |

## Commands

```sh
node libs/gtm/src/cli.js validate                                  # base + every opted-in override, fails closed
node libs/gtm/src/cli.js list                                      # opted-in apps
node libs/gtm/src/cli.js generate --app example --env prd           # one container version to stdout
node libs/gtm/src/cli.js generate --out <dir>                      # <app>.<env>.json for every opted-in app
pnpm exec nx test gtm-kit
```

## Consent Mode v2 rules (fail closed)

- Every non-essential tag lists `"consent": [...]` with one or more of `ad_storage`, `analytics_storage`,
  `ad_user_data`, `ad_personalization`, `functionality_storage`, `personalization_storage`, `security_storage`.
  The generator writes the GTM API `consentSettings: { consentStatus: "needed", consentType: { type: "list", ... } }`.
  A tag marked `"essential": true` with no consent list gets `notNeeded`.
- Triggers may only be the consent triggers: `consentInit` (GTM Consent Initialization, `gtm.init_consent`, after
  the F18 `consent default`) and `customEvent` on `consent_update` (after the F18 `consent update`). All Pages
  (`pageview`), `init`, `gtm.js` and any other event are rejected, so non-essential tags fire only after consent.
  Overrides cannot redefine or remove a base consent trigger.
- Only Google tag types (`googtag`, `gaawe`, `gaawc`) are allowed; custom HTML and custom templates are rejected.
- No secrets or PII: email addresses, phone numbers, API keys, tokens, private keys, credential fields, GTM preview
  auth, and literal `GTM-` container ids fail generation. Container and measurement ids are config, referenced as
  placeholders such as `{{measurement_id}}` (which also keeps `tools/ci/gtm-snippet-guard.mjs` green).
- Unknown keys, unknown triggers, duplicate names, and bad environments are errors.
- The output is checked against the GTM API v2 container version shape before it is returned.

## Determinism

Output is canonical JSON: keys sorted at every level, entities sorted by name, ids assigned from 1 in that order,
`fingerprint` = first 16 hex chars of the SHA-256 of the entity, no timestamps or randomness. Same input, same bytes.

## Override format

```json
{
  "app": "example",
  "optIn": true,
  "environments": ["dev", "stg", "prd"],
  "config": { "measurement_id": { "dev": "G-EXAMPLEDEV", "stg": "G-EXAMPLESTG", "prd": "G-EXAMPLEPRD" } },
  "variables": [{ "name": "dl - measurement id", "type": "c", "value": "{{measurement_id}}" }],
  "tags": [
    {
      "name": "dl - google tag",
      "type": "googtag",
      "consent": ["analytics_storage"],
      "triggers": ["dl - consent initialized", "dl - consent update"],
      "parameters": { "tagId": "{{measurement_id}}" }
    }
  ],
  "remove": []
}
```

An override item with the same name as a base variable or tag replaces it. `remove` drops base variables or tags by name.
`environments` on the override limits which environments are generated; on a tag or variable it limits where it appears.
Placeholders: `{{app}}`, `{{environment}}`, and any `config` key (a string, or an object keyed by environment).
A reference to another GTM variable, such as `{{dl - measurement id}}`, is passed through unchanged.

Naming: every variable, trigger and tag name starts with `dl - `.

## How to add a tag in one PR

1. Opt-in only: make sure `libs/gtm/apps/<app>.json` exists with `"optIn": true`. No live site is opted in today,
   and opting a site in is a separate decision.
2. Add the tag object to that file's `tags` (or to `base/container.json` `tags` if every opted-in app needs it):
   a `dl - ` name, a Google tag `type`, `"consent"` with the Consent Mode v2 types it needs, and `"triggers"`
   naming `dl - consent initialized` and/or `dl - consent update`. Add any config placeholder values under `config`.
3. Run `node libs/gtm/src/cli.js validate` and `pnpm exec nx test gtm-kit`.
4. Optionally inspect the output: `node libs/gtm/src/cli.js generate --app <app> --env prd`.
5. Open the PR with just those files. CI runs the generator checks; nothing is published from this PR.

## CI, diff, publish and rollback (T22, brief F20)

| Command | What it does |
|---|---|
| `node libs/gtm/src/cli.js diff [--app <app>] [--env <dev\|stg\|prd>] [--baseline <dir>]` | Validates, then prints a deterministic Markdown diff of tags, triggers, variables, consent settings and fingerprints for each opted-in app/environment against `<dir>/<app>.<env>.json` (a saved baseline, e.g. the last published version). With no baseline every entity shows as added. Clean no-op (exit 0) when no app is opted in. |
| `node libs/gtm/src/cli.js publish --app <app> --env <e> --pr <n> [--commit <sha>] [--promoted-from <e>] [--dry-run]` | Re-runs full validation (schema, Consent Mode v2, secret/PII, opt-in), then prints the deterministic GTM API v2 call plan and version notes. Dry-run is the default. |
| `node libs/gtm/src/cli.js rollback --app <app> --env <e> --to <versionId> --pr <n> --reason <text> [--commit <sha>]` | Prints the plan that republishes an earlier container version in one command, with PR and reason in the version notes. |

**Environment gating.** `dev` is published on merge to main. `stg` is published only by promotion from `dev`
(`--promoted-from dev`), and `prd` only by promotion from `stg` (`--promoted-from stg`). Each environment has its
own container target, so environments stay isolated. Every published or rolled-back version notes the PR URL
(`--pr`) and optionally the commit.

**Credentials (names only).** A live run needs `GTM_SERVICE_ACCOUNT_JSON` plus, per app and environment,
`GTM_ACCOUNT_ID_<APP>` and `GTM_CONTAINER_ID_<APP>_<ENV>` (for example `GTM_ACCOUNT_ID_EXAMPLE`,
`GTM_CONTAINER_ID_EXAMPLE_PRD`). Values come only from Doppler project `duganlabs`. A live plan fails closed
and lists the missing NAMES when any is unset; values are never printed, and errors are redacted.
`src/publish.js` exposes `executePlan(plan, { transport, getAccessToken, envVars })`, an injected transport seam
that the tests drive with mocks. The CLI wires no transport, so `--live` is refused and T22 makes zero live GTM
API calls.

**CI.** `.github/workflows/gtm.yml` runs `validate` and `diff` on pull requests that touch `libs/gtm`, and the
dry-run `dev` publish plan on merge to main. Nx `gtm-kit` runs the same checks (`check` target) and the tests.

### Rollback runbook

1. Find the last good container version id in GTM (Versions) and the PR that caused the problem.
2. Dry-run: `node libs/gtm/src/cli.js rollback --app <app> --env <e> --to <versionId> --pr <n> --reason "<why>"`.
3. Review the plan and notes, then attach the plan to the incident PR.
4. Live rollback stays disabled until the service account exists in Doppler and a transport is wired.


## Drift detection (T24, brief F22)

`node libs/gtm/src/cli.js drift [--app <app>] [--env <dev|stg|prd>] [--snapshot <file|dir>] [--live] [--auto-revert] [--format markdown|json|both]`

Compares each opted-in app's generated repo container with a live or snapshot container (published
version and/or workspace) for dev, stg and prd. Apps that have not opted in are skipped. With no
opted-in app (today: all 11 live sites) it is a clean no-op (exit 0) and reads no credentials.

**Normalized diff.** Volatile live-only metadata (`fingerprint`, `path`, `accountId`, `containerId`,
`containerVersionId`, `workspaceId`, `tagId`, `triggerId`, `variableId`, ...) is stripped and trigger id
references are resolved to trigger names, so tags, triggers and variables are compared by name and
semantic definition. Added, removed and modified entities are reported with the changed field names.

**Consent downgrades (critical).** A live/snapshot tag is flagged when it weakens or removes the
repo's Consent Mode v2 settings (`consentStatus` not `needed`, consent settings removed, or a
required consent type missing), when an unrecognized (rogue) non-essential tag has no valid consent
settings, or when a non-essential tag fires on a pre-consent trigger (pageview / All Pages,
initialization, `gtm.js`, or any trigger that is not consent initialization or `consent_update`).

**Exit codes.** `0` clean (a clean run is recorded in the output, so silence means checked),
`1` error (bad input, missing snapshot, missing read-only credentials: fail closed),
`2` drift, `3` consent downgrade.

**Reports.** Markdown summary by default, JSON with `--format json`, both with `--format both`.
Reports list names, kinds, field names and consent summaries only, and are scanned and redacted so no
secret or personal data is printed.

**Snapshots.** `--snapshot <file>` takes one payload (with `--app` and `--env`), a
`{ "app.env": payload }` map, an array or `{ "snapshots": [...] }`, or `{ live, workspace }`.
`--snapshot <dir>` reads `<app>.<env>.json` files.

**Live reads (fail closed).** `--live` needs the read-only names `GTM_READONLY_SERVICE_ACCOUNT_JSON`,
`GTM_ACCOUNT_ID_<APP>` and `GTM_CONTAINER_ID_<APP>_<ENV>` (Doppler duganlabs); missing names are
listed, values are never printed, and `.dev.vars` is never read. No read-only fetcher is wired in
T24, so `--live` is refused and no live GTM API call is made. Tests drive the injected fetcher.

**Auto-revert (off by default).** `--auto-revert` adds a deterministic dry-run revert plan per
drifted container that re-publishes the repo container (the `publish` command). It never runs from
the CLI; `executeAutoRevert` only acts through an injected transport in tests. Fixing drift without
review stays off.

**Scheduled check.** `.github/workflows/gtm-drift.yml` runs daily (`cron`) and on
`workflow_dispatch`, writes the report to the job summary, and fails on drift so the failure is the
alert to the owner and CTO.
