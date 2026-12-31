# F14 — OpenRouter model suggestions

- status: done
- owner: tpm
- tier: 0
- worker: CIO +1
- roadmap: R4
- epic: E7
- cards: T16
- prs: https://github.com/DuganLabs/public/pull/528
- source: Owner request, 2026-12-05

## Problem

The owner asked for OpenRouter model suggestions and costs, limited to high-quality models at about $0.05 to $0.10 per million input tokens. On Dec 5, 2026 the owner declined an OpenRouter budget, so all routine work stays on local models. The allow-list is recorded here as an option for later, not a current spend.

## Users

The owner, who may later consider a budget. The CIO, who owns pricing proposals. Chief, who must not move work to OpenRouter until a budget is approved.

## Outcome

The board lists the CIO tier 2 allow-list with live prices from Dec 5, 2026, states the default model, and records that OpenRouter spend is not approved.

## Scope

In: the tier 2 allow-list, prices, roles, quality evidence, and the declined-budget status.
Out: monthly dollar scenarios (F15). Connecting an OpenRouter key meter (F16). Sending any secret or personal data to a provider.

## Acceptance criteria

- [x] The allow-list table uses the Dec 5 live prices and names the default model.
- [x] The brief states that the owner declined an OpenRouter budget on Dec 5, 2026 (local models only) and that this is an option for later.
- [x] Banned or avoid-list models are named so they are not used if a budget is approved later.

## Metrics

None until a budget is approved and real dollar usage can be read from the key. Until then, spend is $0 on OpenRouter for new work.

## Links

- CIO usage plan, Dec 5, 2026
- OpenRouter `/api/v1/models` price list pulled about 2:40 PM PT on Dec 5, 2026

### Status

On Dec 5, 2026 the owner declined an OpenRouter budget. All routine work stays on local models (tier 1). The table below is a later option only. A $25/month cap was proposed and was not approved.

Checked 2026-12-19 by Hermes (T16): all three acceptance criteria hold against the Dec 5 CIO snapshot; the allow-list, default, banned models and declined-budget statement are unchanged and no OpenRouter spend was opened.

Routing rule from the CIO plan, if a budget is later approved: use the first tier that can do the job. Tier 0 is scripts and cached files. Tier 1 is local (Hermes `qwen3.5:9b` or Tower Ollama). Tier 2 is OpenRouter, only for models at or under $0.10 per million input tokens (default ceiling $0.05), and only when local cannot do the work. Tier 3 is Grok Bot agents, for coordination and judgment, not bulk generation. Models above $0.50 per million input tokens are banned without Chief's per-use approval, including `google/gemini-4-neon` and `deepseek-v4-pro`.

### Tier 2 allow-list (live prices, Dec 5, 2026, about 2:40 PM PT)

Dollars per million tokens. Cache is the cached-input price. Context is the published context window.

| Model | Input | Output | Cache | Context | Role |
|---|---|---|---|---|---|
| `deepseek/deepseek-v4.1-flash-1017` (or the `~deepseek/deepseek-flash-latest` alias) | 0.020 | 0.20 | 0.001 | 1M | Default, if a budget is later approved. Already the most-used OpenRouter model in the Nov 26 to Dec 5 window, with about 95% cache hits. Pin the `1017` id in config; the alias may move to a pricier version. |
| `qwen/qwen3.7-flash` | 0.030 | 0.13 | 0.006 | 1M | Second choice for long-output jobs |
| `z-ai/glm-5.3-flash:batch` | 0.023 | 0.068 | 0.009 | 1M | Batch jobs only (async) |
| `deepseek/deepseek-v4-flash-0731` | 0.046 | 0.27 | 0.035 | 1M | Short-term fallback if 1017 degrades. Do not use it as the default at scenario C volume (see F15). |
| `qwen/qwen3-coder-30b-a3b-instruct` | 0.070 | 0.28 | n/a | 262k | Code when the local `qwen3-coder` times out (same model family) |
| `google/gemma-4-26b-a4b-it` | 0.068 | 0.225 | 0.0375 | 262k | Bigger sibling of the local `gemma4:12b` |

Avoid `z-ai/glm-5.2`: input looks cheap ($0.007) but output is $5.80.

### Quality evidence so far

- Local 16-task eval: `gemma4:12b` and `qwen3-coder:30b` both scored 16/16 after regrading (14/16 and 13/16 strict). Gemma was 2.87x faster. Detail is in F13. A harder set with 3 repeats was stopped by the freeze.
- DeepSeek V4.1 Flash carried 499+ Hermes calls on Nov 28 and 29 with no logged quality complaints. That is usage evidence, not an eval.
- Gap: the cheap OpenRouter models have no head-to-head eval yet. First post-freeze step, only if a budget is approved or a one-off under $0.05 is allowed: run the harder set with 3 repeats on the top 3 tier 2 models. Promote a model only if it matches the local pass rate or beats it on the tasks local fails.
