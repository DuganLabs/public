# plan-limits

Schema-validated, dated subscription and plan-limits registry plus a deterministic Markdown table renderer (duganlabs/T14, brief F12). Kept separate from the `tools/usage` usage-meter work (duganlabs/T18).

- Registry: `libs/plan-limits/data/plan-limits.json`
- Generated table: `apps/duganlabs/pm/usage/plan-limits.md` (do not edit by hand)

## Schema

Top level: `{ "schema_version": 1, "entries": [ ... ] }`.

| Field | Required | Rule |
|---|---|---|
| `id` | yes | unique, lowercase kebab-case |
| `service` | yes | service name |
| `plan` | yes | plan or tier, or `unknown` |
| `limit` | yes | limit, or `unknown` |
| `current_usage` | yes | measured usage, or `unknown` |
| `source` | yes | repo path or named record the values came from |
| `verified_date` | yes | ISO `YYYY-MM-DD` of the last verification |
| `stop_rule` | no | stop rules that apply to the service |
| `notes` | no | short context |
| `stale_after_days` | no | per-entry freshness window (default 90) |

Required services: Grok Bot, Cursor / Grok Build, Claude Code, Nx Cloud, GitHub Actions, Cloudflare Workers, Cloudflare Email Sending, Cloudflare Turnstile.

## The `unknown` rule

A plan, limit or usage figure that is not verified from a cited source is written as `"unknown"`. Empty strings and placeholders (`TBD`, `n/a`, `-`) are rejected. Never invent replacement numbers. Personal billing details, email addresses, account ids, tokens and secrets are rejected by a fail-closed scanner.

## Commands

Run from the repo root:

```sh
node libs/plan-limits/src/cli.js validate [--as-of YYYY-MM-DD] [--max-age-days N] [--warn-stale]
node libs/plan-limits/src/cli.js render            # print the table
node libs/plan-limits/src/cli.js render --write    # write apps/duganlabs/pm/usage/plan-limits.md
node libs/plan-limits/src/cli.js check             # validate + fail if the Markdown drifted
node --test 'libs/plan-limits/test/*.test.mjs'
```

`check` runs in CI through the Nx `plan-limits:check` target. An entry is stale when its `verified_date` is more than `stale_after_days` before the as-of date (today by default); stale entries fail unless `--warn-stale` is given.

## Update a service entry in one PR

1. Edit the entry in `libs/plan-limits/data/plan-limits.json` with the newly verified values, cite the source, and set `verified_date`. Leave anything unverified as `unknown`.
2. Run `node libs/plan-limits/src/cli.js render --write`.
3. Run `node libs/plan-limits/src/cli.js check` and `node --test 'libs/plan-limits/test/*.test.mjs'`.
4. Commit the JSON and the regenerated Markdown together.
