# Brief dispatch policy: tier and worker

Every feature brief (`apps/<app>/pm/briefs/F#-slug.md`) has two required header fields. `libs/pm` rejects a brief that is missing either one, and CI fails (`libs/pm/test/model.test.mjs`).

- `tier:` is the cheapest model tier that can do the work (see the org usage plan and the fan-out rules):
  - `0`: a script or no model at all.
  - `1`: a local model (Hermes, or Ollama on the Tower).
  - `3`: a Grok Bot agent (coordination, judgment, review).
  - Tier 2 (OpenRouter) is off because Warren declined that budget. The linter refuses `tier: 2` until Chief turns it back on.
- `worker:` is the owning role plus the most helpers it may use, written as `<ROLE> +<n>`. Roles are CAO, CTO, CDO, CGO, CIO, SEM and TPM. The default is `+1` and the cap is `+2`, for example `worker: CAO +1`.

## Rules

1. **SEM refuses to dispatch a brief that lacks either field,** or that has a value the linter rejects. SEM hands it back to the TPM. No card moves to In Progress without both fields.
2. Moving up a tier needs a reason in the brief (a line in Scope or Links).
3. The TPM reviews `tier` and `worker` when a brief moves to Ready. The Dec 5 backfill set `tier: 0` on every brief by script and picked the worker from the brief's epic, so those values are placeholders until that review.
4. The worker may not use more helpers than its `+n` allows. Helpers never spawn helpers, and work goes in one wave, per the fan-out rules.
5. Name the tier and worker in every dispatch and in the report, so the CIO can count them.

Backfill script: `node tools/pm/backfill-tier-worker.mjs`. It is idempotent and keeps any existing values.
