# F16 — In-repo design-system knowledge base (docs/design-system/) and legacy npmjs unpublish

- status: in_progress
- owner: tpm
- epic: E16
- cards: T517284, T648912
- priority: P1
- size: M
- lane: cdo then sem
- tier: 3
- worker: CDO +1
- source: Warren, via Chief, 2026-12-19

## Problem

Legacy npm packages `@basenative/platform@2.1.0` and `@basenative/ios@2.3.2` hold valuable iOS-inspired visual posture, token, component, behavior, and contrast conventions, but remain published as outdated standalone packages (<300 weekly downloads, single maintainer `warrendugan`) instead of a single in-repo design-system knowledge base paired with Baseline Widely Available modern web guidance.

## Users

Engineering and design agents (CAO, SEM, CDO) and external agents picking up `E16` and `E17` work from the PM boards.

## Outcome

1. All reusable design guidance from `@basenative/platform@2.1.0`, `@basenative/ios@2.3.2`, and Baseline Widely Available modern web standards lives in-repo at `docs/design-system/` and is linked from `AGENTS.md` and `repo-index/INDEX.md` (`basenative/T517284`).
2. Once verified on `main` with zero remaining repo dependencies, `@basenative/platform` and `@basenative/ios` are cleanly unpublished from npmjs (`basenative/T648912`).

## Scope

In: Six knowledge-base files under `docs/design-system/` (`README.md`, `tokens.md`, `tokens.json`, `ios-posture.md`, `components-and-behaviors.md`, `modern-web-guidance.md`), links in `AGENTS.md` and `repo-index/INDEX.md`, dependency audit, and npmjs unpublish of `@basenative/platform` and `@basenative/ios`.
Out: Unpublishing active `@basenative/*@3.x` packages or modifying live site runtime code (tracked in other `E16` cards).

## Acceptance criteria

- [ ] `docs/design-system/` contains all 6 files (`README.md`, `tokens.md`, `tokens.json`, `ios-posture.md`, `components-and-behaviors.md`, `modern-web-guidance.md`) merged on `main` with valid JSON and WCAG 2.2 AA / ADR 0011 alignment (`basenative/T517284`).
- [ ] `AGENTS.md` and `repo-index/INDEX.md` link cleanly to `docs/design-system/` (`basenative/T517284`).
- [ ] Zero dependencies or imports on `@basenative/platform` or `@basenative/ios` remain anywhere in `DuganLabs/public` (`basenative/T648912`).
- [ ] `@basenative/platform` and `@basenative/ios` are unpublished from npmjs (verified 404 on npm registry) only after `basenative/T517284` is merged on `main` (`basenative/T648912`).
- [ ] `node tools/pm/sync.mjs --check`, `pnpm repo-index --check`, `guard.sh`, and repo CI are green.

## Metrics

6/6 knowledge-base files live on `main`; 0 remaining references and 0 published legacy `@basenative/platform` / `@basenative/ios` packages on npmjs.

## Links

- ADR 0011 (100% BaseNative unification): `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Design-system knowledge base: `docs/design-system/README.md`
- Epics: `pm/EPICS.md`
