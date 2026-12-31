# F10 — Local models fine-tuned on BaseNative: research and feasibility

- status: done
- prs: https://github.com/DuganLabs/public/pull/528
- owner: tpm
- tier: 1
- worker: CAO +1
- epic: E15
- cards: T14
- priority: P2
- size: M
- lane: cao
- source: Warren, via Chief, 2026-12-14

## Problem

Local models (Ollama on the Tower and the Mac) draft and groom DuganLabs work, but they know BaseNative only from what fits in a prompt. They do not know its runtime APIs, packages, tokens or conventions, so their BaseNative code needs heavy review. Nobody has measured whether a small fine-tune would close that gap on the hardware we already own.

## Users

Owner. The agent org (CAO, SEM, TPM) running routine drafting and code on local models.

## Outcome

A go or no-go answer, with numbers, on whether a LoRA or QLoRA fine-tune of an open model (Gemma 4 or Qwen3) on BaseNative runtime code and docs beats the base model on BaseNative tasks, trained and served on the Tower.

## Scope

In:
- A dataset plan: which sources under `apps/basenative-framework/workspace` (`packages/*/src`, `docs/`, `llms.txt`, `llms-full.txt`, `DESIGN.md`, `README.md`), how they are split into training pairs, the held-out eval split, licensing (BaseNative is open source), and a check that no secrets or personal data enter the set.
- A feasibility run: LoRA or QLoRA on one open model that fits the Tower (RTX 5070, 12 GB video memory, 64 GB RAM), with peak memory, wall time and the exact model, quantization and hyperparameters recorded.
- An eval of the tuned model against the same base model on the held-out BaseNative tasks, with the results and the method in the repo.

Out: full pretraining or continued pretraining from scratch; buying hardware or paid cloud GPUs; OpenRouter (tier 2 is off); replacing any production model default.

Tier 1 because the work runs on a local model on the Tower; a Grok Bot agent only coordinates and reviews.

Timing: no work starts before the usage pool resets on Wed Dec 16, 2026, 1:33 PM PT, and the card ranks below every GreenPut foundation (E14) card.

## Acceptance criteria

- [x] A dataset plan is committed under `docs/` (sources, pair format, train and eval split, size, licensing, secret and PII scrub) and names the scrub check that ran.
- [x] A feasibility run finished on the Tower, or the PR records the exact failure. Peak video memory, peak RAM, wall time, base model, quantization and LoRA settings are recorded.
- [x] The tuned model and the base model are scored on the same held-out BaseNative eval set, and the PR reports both scores and the method.
- [x] A go or no-go recommendation with the next step, for Chief.
- [x] No adapter weights, datasets with secrets, or personal data are committed. Large artifacts stay on the Tower, and the repo records where.

Checked 2026-12-19 by Hermes (T14): method and results are in `docs/agentic/local-model-finetune.md`. Dataset 700 pairs (498 docs, 202 pkg) from a 72-doc / 558-src snapshot, 8 files excluded by the scrub, 10 docs files held out (35 cloze eval items). Qwen3-1.7B 4-bit NF4 QLoRA, 120 steps, 12 min 14 s, torch GPU peak 4.23 GB (nvidia-smi 11.4 GB), RAM peak 8.16 GB. Eval: base 1/35 (2.9%) vs tuned 3/35 (8.6%). Recommendation: no-go for this recipe; next step (instruction-shaped answers + code eval, then Qwen3-4B) is in the doc.

## Metrics

Eval score of the tuned model against the base model on the held-out set. Peak video memory and wall time of the run.

## Links

- `apps/basenative-framework/workspace/packages/`
- `apps/basenative-framework/workspace/llms-full.txt`
- `apps/basenative-framework/workspace/packages/evals/`
