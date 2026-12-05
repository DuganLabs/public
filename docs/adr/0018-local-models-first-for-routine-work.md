# ADR 0018 — Local models (Ollama / Hermes) first for routine agent work

- Status: Accepted
- Date: 2026-12-05

## Context

Routine agent work (summaries, lint fixes, log triage, index refresh) should not spend cloud tokens that are reserved for harder thinking.

## Decision

Use local models first for routine work. Ollama and Hermes are the local entry points; Hermes runs a local model first and may fall back to a cloud model. Visual review, interactive architecture, and small fast edits can stay on the interactive cockpit. Delegated work returns a short summary; it is checked with `git diff` or tests before it ships, and it does not commit or push.

## Consequences

- Cheap, repeatable tasks should be attempted locally before a cloud model.
- Earlier docs PRs already described model routing and `hermes_delegate`; [PR #92](https://github.com/DuganLabs/public/pull/92) recorded the local-first Ollama / cheap-delegation rule in `AGENTS.md`.

## Links

- [PR #92](https://github.com/DuganLabs/public/pull/92)
- [PR #53](https://github.com/DuganLabs/public/pull/53), [PR #55](https://github.com/DuganLabs/public/pull/55)
- `AGENTS.md` (Model routing; Local models and cheap delegation)
