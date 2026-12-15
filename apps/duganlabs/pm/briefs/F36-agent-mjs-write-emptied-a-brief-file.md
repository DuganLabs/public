# F36 — agent.mjs --write must never empty a brief file

- status: accepted
- owner: tpm
- tier: 1
- worker: CAO +0
- epic: E5
- cards: T64
- priority: P1
- size: S
- source: SEM, 2026-12-14 (T61 Done move, #217, board #222)

## Problem

During the T61 Done move (#217, board move #222), `node tools/pm/agent.mjs ... --write` emptied the F4 brief file. A helper restored it, and F4 on main is intact. Earlier moves through agent.mjs worked, so something in the current briefs triggers it. The committed #222 diff touches only BOARD.md files, pm.generated.js and repo-index, so the emptying happened in a working copy and was restored before the commit.

Hypothesis (unverified): with `--write`, agent.mjs rewrites every brief in the app, not only the one a proposal touched (`for (const b of next.briefs ?? []) writeFileSync(...)` in `tools/pm/agent.mjs`). `writeFileSync` truncates the target in place before writing, so an interrupted or failed write, or a brief whose serialized form comes out empty, leaves a 0-byte file, and nothing checks the output size. A TPM repro on a scratch copy of main 95374804 (a SEM move of duganlabs T8 with `--write`) left all 35 duganlabs briefs byte-identical, and every brief in the repo round-trips through `parseBrief` and `serializeBrief` unchanged. So the trigger was not reproduced and may depend on the working copy or the reply used at the time.

## Users

SEM and TPM, who move cards with agent.mjs; anyone who relies on the briefs as the source of truth.

## Outcome

A board move through agent.mjs never leaves a brief empty or shorter than it was, and a regression test proves it.

## Scope

In: `tools/pm/agent.mjs` write path, `serializeBrief` output checks, and tests on a fixture copy of apps/<app>/pm.
Out: changing the board FSM or the brief format. Not UI, so no CDO design ACs.
Tier 1: a small tooling fix with tests.

## Acceptance criteria

- [ ] The bug is reproduced with a failing test on a fixture copy of the PM files.
- [ ] Briefs are never truncated in place: each write goes to a temp file in the same directory and is renamed over the target.
- [ ] agent.mjs refuses to write a brief whose output is empty, or shorter than the file it replaces unless the proposal intentionally edits that brief, and exits non-zero with the file name.
- [ ] A regression test covers the empty and shrunken cases and the atomic write.
- [ ] A dry run across all current briefs is byte-stable: reading and serializing every brief returns the same bytes.

## Metrics

Brief files emptied by agent.mjs --write: 1 reported; target 0.

## Links

- tools/pm/agent.mjs; libs/pm/src/model.js (parseBrief, serializeBrief); libs/pm/src/runner.js
