# F6 — Scheduled TPM and SEM loop on local Ollama

- status: accepted
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R3
- epic: E5
- cards: T8
- prs: 
- source: SEM request, 2026-12-05

## Problem

`node tools/pm/agent.mjs <app> status|propose|queue` can run one app, and Hermes can run that command, but nothing runs it on a schedule or opens a pull request. docs/agentic/pm.md describes the loop. It is not built. There is no cron in .github/workflows for it.

## Users

The TPM and the SEM, proposing changes. The owner, reviewing one pull request per app.

## Outcome

On a schedule, Hermes runs the TPM and the SEM for every app on local Ollama. An app gets one pull request only when its PM files would change. That pull request merges only when CI is green.

## Scope

In: a scheduled Hermes run on the Mini or the Tower, using tools/pm/agent.mjs and libs/pm/src/runner.js.
Out: OpenRouter as the default model. Out: merging a pull request with a red check. Out: the owner-only moves (accepting spend: yes, and moving to done with no pr).

## Acceptance criteria

- [ ] For each app with apps/<app>/pm/BOARD.md, one pass runs `node tools/pm/agent.mjs <app> status`, then `propose --role tpm --model ollama:qwen3-coder:30b`, then `propose --role sem --model ollama:qwen3-coder:30b`. The model is reached through OLLAMA_HOST. The default pass does not call OpenRouter and does not read OPENROUTER_API_KEY.
- [ ] The runner still applies at most 10 proposals (applyProposals slices the reply). A move refusal() rejects is not written, and the rejection text is the string refusal() returns. A spend: yes item is not moved to accepted, because the roles are tpm and sem. A move to done is not applied when both pr and prs are empty.
- [ ] When that app's product.md, BOARD.md, and briefs/ are unchanged after the pass, no pull request is opened for that app.
- [ ] When they differ, exactly one pull request is opened for that app. It may also contain that app's regenerated pm.generated.js, the root BOARD.md, and the repo index from `node tools/pm/sync.mjs`. It does not edit another app's product.md, BOARD.md, or briefs/.
- [ ] The pull request is merged only after the CI workflow is green: bash tools/ci/guard.sh, node tools/repo-index/build.mjs --check, and nx affected check, test, and build (pm:test runs sync --check). A failing check leaves the pull request open.

## Metrics

none

## Links

- tools/pm/agent.mjs
- libs/pm/src/runner.js
- libs/pm/agents/tpm.md
- libs/pm/agents/sem.md
- docs/agentic/pm.md
- .github/workflows/ci.yml
