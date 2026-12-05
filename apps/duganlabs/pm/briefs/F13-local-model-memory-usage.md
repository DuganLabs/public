# F13 — Local model memory usage

- status: proposed
- owner: tpm
- tier: 0
- worker: CIO +1
- roadmap: R4
- epic: E7
- cards: T15
- prs: 
- source: Owner request, 2026-12-05

## Problem

Local models are the only approved route for routine agent work after the owner declined an OpenRouter budget on Dec 5, 2026. Installed size, what is loaded, and how the 16-task eval used the Tower GPU were not on the board.

## Users

The owner, the CIO, and anyone routing work to the Tower or the Mac mini.

## Outcome

The board has a dated, read-only snapshot of what is installed and loaded on each Ollama port, plus the 16-task eval of `gemma4:12b` against `qwen3-coder:30b`. No model was started or stopped to take the snapshot, and Hermes was left running.

## Scope

In: live `ollama` process and tag lists on the Tower (:11434 and the Hermes instance on :11435) and the Mac mini, Tower `nvidia-smi` memory, OS RAM, and the Dec 5 16-task eval results.
Out: starting, stopping, or unloading any model. OpenRouter prices (F14). Subscription limits (F12).

## Acceptance criteria

- [ ] The live snapshot table below records GPU and RAM figures with a timestamp in America/Los_Angeles (PT).
- [ ] Both Tower Ollama ports and the Mac mini ports are listed, including "no model loaded" when that was the live state.
- [ ] The 16-task eval table for `gemma4:12b` and `qwen3-coder:30b` is included, with the regrade caveat.

## Metrics

Live GPU MiB used / total, OS RAM free, and eval wall time plus pass rate. Next snapshot should reuse the same columns.

## Links

- CIO 16-task eval write-up, Dec 5, 2026 (`RESULTS-2026-12-05.md`)
- Tower status script `ollama-status` and `nvidia-smi` (read-only)
- Mac mini `ollama ps` / `ollama list` and `ollama-status`

### Live snapshot

Taken 2026-12-05 at about 2:50 PM PT (America/Los_Angeles). Read-only: HTTP `/api/ps` and `/api/tags`, `nvidia-smi`, OS memory, and the existing status scripts. The Tower `ollama` CLI was not on `PATH`; tag sizes there are from the API `size` field. Mac sizes are from `ollama list`. No model was started or stopped.

| Machine | Endpoint | Server | Loaded now | Hardware |
|---|---|---|---|---|
| Tower | `127.0.0.1:11434` (main Ollama) | ON, Ollama v0.40.19, loopback only | no model loaded (`/api/ps` empty; status script: "no model loaded") | NVIDIA GeForce RTX 5070: 1162 MiB used, 12227 MiB total, 10782 MiB free. OS RAM 31.9 GB total, 20.69 GB free (status script ram_free 20.6 GB). |
| Tower | `127.0.0.1:11435` (Hermes Ollama) | Responding | no model loaded (`/api/ps` empty) | Same GPU and RAM as the row above (one GPU). Tag list identical to :11434 (same names, sizes, and digests; shared model store). |
| Mac mini | `127.0.0.1:11434` | Ollama v0.40.19 | no model loaded (`ollama ps` empty; `/api/ps` empty) | 16 GB unified memory (hw.memsize 17179869184). |
| Mac mini | `127.0.0.1:11435` | ON, Ollama v0.40.19, loopback only (status script) | no model loaded | Status script: ram_free about 5.3 GB (unified memory). Same tag list as :11434. |

The 1162 MiB GPU used with no Ollama model loaded matches the earlier CIO eval unload reading (status script "no model loaded", GPU 1162 MiB used). That baseline occupancy was not attributed in this pass.

### Tower installed models (:11434 and :11435, identical lists)

Sizes are decimal GB from the API `size` in bytes (bytes / 1e9, one decimal), which matches how `ollama list` reports size. All listed models are Q4_K_M except `nomic-embed-text:latest` (F16).

| Name | Size (GB) | Params | Notes |
|---|---|---|---|
| gemma4:12b | 8.0 | 11.9B | Eval candidate. Digest `6114515d63c1…`. Library tag `gemma4:12b-it-q4_K_M`. |
| qwen3.5:9b | 6.6 | 9.0B | Hermes active model as of the Dec 5 usage plan (provider local since Nov 30). Not loaded at snapshot time. |
| qwen3-coder:30b | 18.6 | 30.5B | Eval candidate. 18.6 GB weights; only about half fits in 12 GB video memory (eval: 9.7 GB on GPU, rest CPU). |
| hermes-qwen3-8b-64k:latest | 5.2 | 8.2B | |
| qwen3:8b | 5.2 | 8.2B | |
| hermes-ministral-8b-64k:latest | 6.0 | 8.9B | |
| hermes-granite-8b-64k:latest | 5.3 | 8.8B | |
| nomic-embed-text:latest | 0.3 | 137M | F16 |
| qwen3:14b | 9.3 | 14.8B | |
| greenput-builder-v3:latest | 4.8 | 7.6B | |
| qwen2.5-coder:3b | 1.9 | 3.1B | |
| qwen2.5vl:7b | 6.0 | 8.3B | |
| greenput-builder-v2:latest | 4.8 | 7.6B | |
| greenput-builder:latest | 4.8 | 7.6B | |
| qwen2.5-coder:7b | 4.7 | 7.6B | |
| qwen2.5-coder:14b | 9.0 | 14.8B | |
| granite4.1:8b | 5.3 | 8.8B | |
| ministral-3:8b | 6.0 | 8.9B | |

### Mac mini installed models (`ollama list`, both ports)

| Name | Size (GB) | Modified (as listed) |
|---|---|---|
| qwen3:14b | 9.3 | 5 days before the snapshot |
| hermes-ministral-8b-64k:latest | 6.0 | 9 days before |
| ministral-3:8b | 6.0 | 9 days before |
| hermes-qwen3-8b-64k:latest | 5.2 | 9 days before |
| qwen3:8b | 5.2 | 9 days before |
| qwen2.5-coder:14b | 9.0 | 3 months before |

The Mini does not have `gemma4:12b`, `qwen3.5:9b`, or `qwen3-coder:30b` installed.

### 16-task eval (Tower :11434, 2026-12-05 2:23 to 2:30 PM PT)

Instance: Ollama v0.40.19 on `127.0.0.1:11434` (Hermes :11435 was not used). GPU RTX 5070 12 GB. `num_ctx` 16384, think off, temperature 0, one run, cold prefill, warm-up excluded from wall time. `gemma4:12b` 8.0 GB; `qwen3-coder:30b` 18.6 GB, 9.7 GB on GPU, rest CPU.

| Rubric | Model | Pass | Tokens in | Tokens out | Wall s | Median s/task | Out tok/s | Correct/hour |
|---|---|---|---|---|---|---|---|---|
| strict (as first run) | qwen3-coder:30b | 13/16 | 112,139 | 2,121 | 184.1 | 11.96 | 41.9 | 254 |
| strict | gemma4:12b | 14/16 | 126,425 | 2,549 | 64.2 | 4.01 | 128.1 | 785 |
| regraded (3 summary + 1 nav check loosened) | qwen3-coder:30b | 16/16 | same | same | 184.1 | 11.96 | 41.9 | 313 |
| regraded | gemma4:12b | 16/16 | same | same | 64.2 | 4.01 | 128.1 | 897 |

Gemma was 2.87x faster on wall time (0.35x), 2.87x on correct/hour, 3.06x on output tok/s, and loaded in 5.7 s vs 20.0 s. After regrading, pass rate was equal (16/16). Caveat: the regrade followed a look at the answers (strict checks had asked for an INDEX mention in a PR summary and an exact package name where a path was a correct answer). The set is now saturated, so it does not separate quality. A harder set with 3 repeats was stopped by the usage freeze.
