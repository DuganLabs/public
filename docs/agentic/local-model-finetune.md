# Local model QLoRA feasibility on BaseNative (T14 / basenative F10)

Status: feasibility run finished on the Tower, 2026-12-19. Hermes, for the CAO lane.
Card: `basenative/T14`. Brief: `basenative/F10-local-models-fine-tuned-on-basenative`.

## Outcome

The run finished: a 4-bit QLoRA adapter for `Qwen/Qwen3-1.7B` trained on 700 BaseNative documentation and package-JSDoc pairs in 12 min 14 s on the tower's RTX 5070 (4.23 GB torch GPU peak; 8.16 GB process RAM peak). On the 35-item held-out eval the base model scored 1/35 (2.9%) and the tuned model 3/35 (8.6%). That is a positive but very small delta, so the recommendation is **no-go for this recipe** as a production path, with a concrete next experiment below.

## Dataset plan

Sources (inside `apps/basenative-framework/workspace`, read from the `origin/main` snapshot at the start of the run):

- `docs/` (68 Markdown files) plus `llms.txt`, `llms-full.txt`, `DESIGN.md` and `README.md` (72 documentation candidates, 66 kept after the scrub below).
- `packages/*/src` (558 JavaScript, CSS and HTML files; 447 `.js`).

Pair format: JSON Lines chat pairs, `{"messages": [{"role": "user", ...}, {"role": "assistant", ...}], "source": ..., "kind": ...}`, two kinds:

- `docs`: one pair per Markdown section (150-3,200 characters, split at `##`-`####` headings). The prompt asks for the explanation or code example for that heading; the answer is the section body with its exact API names, attributes and code.
- `pkg`: one pair per JSDoc block immediately followed by an exported declaration (`function`, `const`, `let`, `class`) in `packages/*/src/**/*.js`. The prompt asks what the export does and its signature; the answer is the export declaration plus its JSDoc (80-2,000 characters).

Size: **700 pairs** (498 `docs`, 202 `pkg`) after a deterministic shuffle and cap; 584,391 characters of prompt+answer text (about 146k tokens at 4 chars/token). 148 short or oversized sections were skipped. Tokenizer truncation at 1,024 tokens affected 0 pairs in the training set.

Split: file-level, by `sha1(relative source path) % 9 == 0` on the kept documentation files. Ten documentation files are held out whole and contribute nothing to training:

`api/cli.md`, `api/forms.md`, `api/hmr.md`, `api/icons.md`, `api/validate.md`, `api/visual-builder.md`, `backlog/README.md`, `blog/2026-04-basenative-v1.md`, `package-inventory.md`, `roadmap.md`.

Held-out eval set: 35 cloze items built automatically from inline code spans in those ten files. An item is one documentation sentence with one backticked term replaced by `____`; the prompt asks for only the missing term. Scoring is normalised containment (case and punctuation aside, the expected identifier must appear in the generated answer). One greedy sample per item, `max_new_tokens=24`. The eval set was never used in training.

Licensing: the BaseNative workspace is Apache-2.0 (`apps/basenative-framework/workspace/LICENSE`), and the Qwen3-1.7B model card is Apache-2.0. Both permit this research use. No third-party data was added.

Secret and PII scrub: `build_dataset.py` ran nine regex classes over every candidate file before any pair was built (AWS key, generic secret key, GitHub token, Slack token, private key block, Google API key, assigned secret/password/token literal, SSN, email address). Result: 8 files excluded whole, none trained:

- 6 documentation files with contact email addresses: `api/db.md`, `api/fetch.md`, `api/notify.md`, `guides/multi-tenancy.md`, `guides/multitenant-saas.md`, `llms-full.txt`.
- 2 test files with fixture secrets only: `packages/integrations/src/plaid.test.js` (assigned test secret), `packages/notify/src/notify.test.js` (emails and a test private-key block).

No real secret or personal datum was found in the remaining 622 files (0 remaining hits). The raw dataset and all derived files are not committed.

Artifacts stay on the Tower under the user's home, at `$HOME/ai-agent-home/hermes/models/basenative-lora-20261219/`: `build_dataset.py`, `train.jsonl`, `eval.jsonl`, `dataset_stats.json`, `scrub_report.json`, the 3.8 GB `model/` snapshot, the `adapter/` weights, `train_lora.py`, `eval_compare.py`, `train.log`, `eval.log`, `train_meta.json`, `eval_results.json`. Nothing in that directory is committed; the repo holds only this document.

## Feasibility run

Host: the Tower, Windows 11, NVIDIA GeForce RTX 5070 (12 GB video memory), 64 GB system RAM. Python 3.12.10 venv; torch 2.11.0+cu128 (CUDA available), transformers 5.27.1, peft 0.22.0, bitsandbytes 0.51.0.

Model and quantization: `Qwen/Qwen3-1.7B` (Hugging Face snapshot), 4-bit NF4 QLoRA with double quantization and bf16 compute; LoRA rank 16, alpha 32, dropout 0.05, `bias=none`, targets `q_proj k_proj v_proj o_proj gate_proj up_proj down_proj`; 17,432,576 trainable parameters (1.687% of 1,033,364,480); all other weights frozen.

Training settings: maximum length 1,024 tokens; per-device batch 1 with 8-step gradient accumulation (effective batch 8); 120 optimizer steps (1.37 epochs over the 700 pairs); learning rate 2e-4 cosine with 6 warm-up steps; AdamW; gradient checkpointing; seed 19; no interim checkpoints; the adapter is written at the end (78 MB, `adapter_model.safetensors`).

Results:

- Wall time: **734.1 s (12 min 14 s)**, about 6.1 s/step including load and adapter save.
- Peak video memory: torch `max_memory_allocated` **4.23 GB**; `nvidia-smi` showed **11,414 MiB of 12,227 MiB** in use at steady state (includes CUDA context and allocator pools).
- Peak system RAM: **8.16 GB** working set (`PeakWorkingSet64` of the training Python process, read mid-run at step ~43).
- Training loss: 4.089 at step 1 → 1.56 at step 115; 1.90 at step 120 (`log_history` in `train_meta.json`).

Failures and workarounds (both recorded because the brief asks for the exact failure if the run cannot finish; the run itself finished):

- First launch failed with `ModuleNotFoundError: No module named 'triton'` inside `kernels-community/liger-kernels` (transformers 5.x auto-selected a CUDA kernel package; triton is not available on Windows). Passing `use_kernels=False` to `from_pretrained` fixed it.
- Ollama's `qwen3.5:9b` was holding 6.3 GB of video memory; it was stopped (`ollama stop qwen3.5:9b`) to free VRAM before training. No OOM occurred.

## Eval: tuned vs base on the same held-out set

Method: same 35 held-out cloze items for both models, same `enable_thinking=False` chat template and prompt, greedy decoding, `max_new_tokens=24`. A hit means the normalised expected identifier appears in the generated text.

| Model | Hits | Score |
|---|---|---|
| `Qwen/Qwen3-1.7B` base, 4-bit NF4 | 1/35 | 2.9% |
| Base + QLoRA adapter (120 steps) | 3/35 | 8.6% |

Base hit: `enterprise`. Tuned hits: `@basenative/visual-builder`, `@basenative/runtime`, `@basenative/icons`. Eval wall time 12.4 s (base) and 92.3 s (adapter loaded); torch GPU peak 1.31 GB / 1.40 GB.

Limits, stated plainly: the eval has 35 auto-built cloze items, one seed, and measures documentation recall, not code generation. Both models frequently answer with a sentence or a pasted documentation fragment instead of the single requested term (this depresses both scores and is a formatting/training-target weakness). A +2-item delta on 35 items is directional only, not a statistical result.

## Recommendation

**No-go for this recipe as it stands.** The engineering path is proven on the Tower (fits 12 GB with headroom, 12 minutes for 1.37 epochs, adapter 78 MB), but 1/35 → 3/35 is too weak to justify serving or routing work to this adapter.

Next step for Chief, before spending more compute on a larger model: change the training targets to instruction-shaped answers (short direct answers and concrete code edits rather than whole documentation sections), add a held-out code-generation eval derived from held-out BaseNative source/docs alongside the cloze set, and only then re-run on `Qwen/Qwen3-4B` (the 4.23 GB allocated peak leaves room) with the same scrub and split rules. Until then, local model defaults and production routing are unchanged.
