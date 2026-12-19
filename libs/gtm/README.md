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