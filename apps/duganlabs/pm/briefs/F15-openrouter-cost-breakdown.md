# F15 — OpenRouter cost breakdown

- status: done
- owner: tpm
- tier: 0
- worker: CIO +1
- roadmap: R4
- epic: E7
- cards: T17
- prs: https://github.com/DuganLabs/public/pull/528
- source: Owner request, 2026-12-05

## Problem

The owner asked for a cost breakdown of OpenRouter work versus what was already spent. The CIO estimated monthly scenarios A, B, and C, and a Nov 26 to Dec 5 actual-period estimate. Those figures were not on the board. An OpenRouter budget was declined on Dec 5, 2026, so these remain planning numbers, not an approved spend.

## Users

The owner, who may later consider a budget. The CIO, who owns the estimates. Chief, who relays budget asks and does not enable OpenRouter until one is approved.

## Outcome

The board shows scenarios A, B, and C, the Nov 26 to Dec 5 estimate, and the assumptions behind them, clearly labeled as estimates.

## Scope

In: monthly scenarios, the Nov 26 to Dec 5 window, assumptions, and the declined $25/month proposal.
Out: the model allow-list itself (F14). Grok Bot weekly shares (F12). Live key credits (F16; not yet connected, so these dollars are list-price estimates).

## Acceptance criteria

- [x] Scenarios A, B, and C are in a table with volume, model, and estimated dollars per month.
- [x] The Nov 26 to Dec 5 estimate of about $20.09, including $16.47 from `google/gemini-4-neon`, is included.
- [x] Assumptions are written next to the figures, including the 95% cache-hit dependency and that Grok Bot usage is shares, not tokens.

## Metrics

List-price estimates from the OpenRouter price list and Hermes `session_model_usage` token counts. `actual_cost_usd` was 0 on every Hermes row, so these are estimates until the key usage API is connected (F16).

## Links

- CIO usage plan, Dec 5, 2026, section 2
- Hermes Tower usage aggregate, Dec 5, 2026

### Status

On Dec 5, 2026 the owner declined an OpenRouter budget. Local models only. The $25/month cap recommended for scenario C was not approved. The table is an option for later.

Checked 2026-12-19 by Hermes (T17): all three acceptance criteria hold; arithmetic re-checked from the stated unit (A ≈ $1.32, B ≈ $3.95, C ≈ $19.75, C at 0731 ≈ $223.50, 0%-cache B ≈ $24.00). Still list-price estimates only.

### Nov 26 to Dec 5, 2026 actual-period estimate

Window: 21-day Hermes Tower database, with usage rows from Nov 26 to Dec 5, 2026. Source: read-only aggregate of `session_model_usage`. Prices from the provider list. `actual_cost_usd` is 0 on every row.

- Window totals: 2,246 API calls. OpenRouter 1,589 calls (70.7%), about **$20.09** estimated. Local 657 calls (29.3%), $0.
- **$16.47** of that $20.09 (82%) was one Discord session on Nov 29 on `google/gemini-4-neon` (139 calls; $3 per million input tokens, $15 output). That model is now banned without Chief's per-use approval (F14).
- Other OpenRouter lines in the window: DeepSeek v4-pro about $0.435 + $2.217; DeepSeek V4.1 Flash / Flash 1017 lines about $0.374 + $0.252 + $0.200 + $0.141 (under $1 of Flash work on Nov 28 and 29).
- Since Nov 30 (after the Nov 29 config restore): 100% local, 0 OpenRouter calls in the database. Active model: `qwen3.5:9b`.
- Cache read share of the prompt (provider-reported): DeepSeek V4.1 Flash 95.2%, Flash 1017 95.6%, v4-pro 90.3%, gemini-4-neon 85.3%.
- The Mac mini Hermes usage was not read in this window (F16).

### Monthly scenarios if a budget is later approved (estimates)

Measured unit, from Nov 28 and 29, the busiest OpenRouter days (DeepSeek Flash and Pro, excluding the gemini-4-neon session): about 2.3M uncached input, 37.7M cached input, and 0.24M output tokens per day.

| Scenario (estimates) | Volume | Model | $ per month |
|---|---|---|---|
| A. Today's Hermes overflow | The unit above on about 10 days a month | V4.1 Flash 1017 | ~$1.30 |
| B. All routine Hermes work on OpenRouter | The unit above every day | V4.1 Flash 1017 | ~$4 |
| C. Also moving Grok Bot routine work (summaries, research, log reads, about 60% of agent token volume) | 5x the unit every day | V4.1 Flash 1017 | ~$20 |
| C at the fallback model | 5x the unit every day | V4 Flash 0731 (cache price is 35x higher) | ~$225 |
| What was estimated on Nov 29 | One gemini-4-neon session | gemini-4-neon | $16.47 in one day |

### Assumptions

- Daily cost at the unit is `2.3 × 0.020 + 37.7 × 0.001 + 0.24 × 0.20`, about $0.13 a day on 1017. That rests on cache hit rates staying around 95%. At 0% caching, scenario B would be about $25 a month.
- Scenario C's 5x multiplier is an estimate. Grok Bot reports only shares of usage, not tokens, so today's Grok Bot work cannot be converted into token volume with a measured factor.
- Prices are live as of Dec 5, 2026 and can change. Pin `deepseek-v4.1-flash-1017` in config; the `~deepseek/deepseek-flash-latest` alias may move to a pricier version.
- The CIO recommendation was to budget for scenario C at $25 a month with a hard credit limit on the key, and to treat 0731 as a short-term fallback only (it would blow a $25 cap at that volume). That budget was declined.
- Expected real spend under that proposal was $4 to $20 a month once routing was in place, compared with about $20 in the 10 days ending Dec 5, mostly from one expensive model.
