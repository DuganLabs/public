# @duganlabs/usage — read-only usage-meter collector

duganlabs T18, brief F16 ("Usage tracking that needs connecting"). A small CLI and library that reads
the five usage meters F16 lists as disconnected and writes one normalized report as JSON or Markdown,
with per-agent attribution. A meter that is not connected or cannot be read is reported as
`status: "unknown"` with a machine-readable `reason`; values are never estimated or defaulted.

## Guarantees

- **Read-only.** Local snapshot files are only read. Network access is off by default; with
  `--allow-network` the only requests are HTTP `GET` to the GitHub billing usage API and to OpenRouter
  `/api/v1/key` and `/api/v1/credits` (key/credit metadata).
- **Zero spend.** No inference, completion or generation endpoint is ever called, so OpenRouter spend
  stays disabled. Nx Cloud is read from a saved export only (no new login or token).
- **Zero secrets.** Credential *values* come only from the environment (Doppler project `duganlabs`,
  e.g. `doppler run -- node libs/usage/src/cli.js --allow-network`). Only credential *names* appear in
  code and docs. Missing or malformed credentials fail closed: the meter is `unknown` with reason
  `credential_missing` or `credential_malformed`, and no request is made. All output passes through
  redaction that removes credential values, token-like strings and email addresses.

## CLI

```sh
node libs/usage/src/cli.js [report] [--json | --markdown | --format json|markdown|both] \
  [--github-actions <file>] [--nx-cloud <file>] [--grok-snapshot <file>] [--local-usage <file>] \
  [--openrouter-key <file> [--openrouter-credits <file>]] \
  [--allow-network] [--now <iso>] [--out <file>]
```

Default format is Markdown. Unknown meters do not fail the run (exit 0); usage errors exit 2.

| Meter | Flag (saved file) | Live read with `--allow-network` |
|---|---|---|
| GitHub Actions minutes | `--github-actions` | GET org billing usage, needs `GH_TOKEN` or `GITHUB_TOKEN` |
| Nx Cloud credits | `--nx-cloud` | none (file only) |
| Grok Bot pool snapshot | `--grok-snapshot` | none (file only) |
| Local Ollama / Hermes usage | `--local-usage` | none (file only) |
| OpenRouter key usage / credits | `--openrouter-key`, `--openrouter-credits` | GET `/api/v1/key` and `/api/v1/credits`, needs `OPENROUTER_API_KEY` |

## Environment variables (names only)

- `GH_TOKEN` or `GITHUB_TOKEN`: read-only GitHub billing usage.
- `OPENROUTER_API_KEY`: read-only OpenRouter key/credit metadata.

## Source file shapes (fixtures in `test/fixtures/`)

- GitHub: `{ "minutes": 12, "period"?, "byAgent"?: [{ "agent", "minutes" }] }` or the billing API body
  `{ "usageItems": [{ "product": "actions", "quantity", "unitType": "Minutes" }] }`.
- Nx Cloud: `{ "creditsUsed": 1250, "creditsIncluded"?, "period"?, "byAgent"?: [{ "agent", "credits" }] }`.
- Grok Bot: one snapshot, a list, or `{ "snapshots": [...] }` of
  `{ "capturedAt": <iso>, "poolPercent": 0..100, "bots"?: [{ "bot", "sharePercent" }] }`; the latest snapshot is used.
- Local Ollama / Hermes: a list or `{ "entries": [...] }` of
  `{ "agent", "promptTokens", "completionTokens", "requests"? }` (Ollama's `prompt_eval_count` / `eval_count` also accepted).
- OpenRouter: saved bodies of `/api/v1/key` (`{ "data": { "usage", ... } }`) and `/api/v1/credits`
  (`{ "data": { "total_credits", "total_usage" } }`). The key label is not copied into the report.

## Report schema (`duganlabs.usage-report/v1`)

```json
{
  "schema": "duganlabs.usage-report/v1",
  "generatedAt": "<iso>", "readOnly": true, "zeroSpend": true,
  "meters": [{
    "id": "github_actions_minutes", "label": "...", "status": "measured | unknown",
    "reason": null, "detail": null, "unit": "minutes", "value": 130.5,
    "metrics": {}, "period": null, "capturedAt": null, "source": "...", "byAgent": []
  }],
  "attribution": [{ "agent": "ci", "meter": "github_actions_minutes", "status": "measured", "reason": null, "value": 130.5, "unit": "minutes" }],
  "summary": { "measured": 1, "unknown": 4 }
}
```

Meter ids: `github_actions_minutes`, `nx_cloud_credits`, `grok_bot_pool`, `local_ollama_hermes`,
`openrouter_key_credits`.

Unknown reasons: `not_configured`, `file_not_found`, `file_unreadable`, `malformed_source`,
`credential_missing`, `credential_malformed`, `request_failed`, `http_error`, `no_snapshots`.
An unknown meter always has `value: null`.

Attribution: every meter has at least one row. A measured meter without an agent split is attributed to
`unattributed` (reason `no_agent_split_in_source`); an unknown meter gets a row with `agent: null` and the
meter's reason. For Grok Bot, the per-agent value is the bot's share percent.

## Library

```js
import { collectUsage, renderJson, renderMarkdown } from '@duganlabs/usage';
const report = await collectUsage({ files: { nx: 'nx.json' } });
```

## Tests

```sh
node --test 'libs/usage/test/*.test.mjs'
```
