# F5 — Initial BaseNative token and component adoption (completed; full 11-domain unification in E16)

- status: done
- prs: https://github.com/DuganLabs/public/pull/276, https://github.com/DuganLabs/public/pull/293, https://github.com/DuganLabs/public/pull/437
- owner: tpm
- tier: 3
- worker: CDO +1
- epic: E6
- cards: T7, T8, T9
- priority: P1
- size: L
- lane: cao then sem
- source: CDO design audit, 2026-12-05

## Problem

The Dec 5 audit found the shared landing, login, and owner pages rendered with ad-hoc token names and `--bn-*` aliases, while `apps/t4bs/private` and `apps/pendingbusiness/private` lagged behind the BaseNative 3.x line.

## Users

Developer. Visitor. Owner.

## Outcome

Initial shared-UI token mapping (`T7`, `#276`), shared-UI BaseNative adoption (`T8`, `#293`), and 3.x dependency upgrades for `t4bs` and `pendingbusiness` (`T9`, `#437`) shipped. All remaining work to enforce **100% BaseNative across every live page and subdomain of all 11 DuganLabs domains** (zero custom UI/CSS, single domain brand config, CI guard) is tracked under **Epic `E16` (`docs/adr/0011-basenative-unification-zero-custom-ui.md`)** — there is no "coming-soon sites only" scope.

## Scope

In: Completed initial three cards (`T7`, `T8`, `T9`).
Out: Ongoing 100% BaseNative unification across every page and subdomain of all 11 domains (folded into `E16`: `basenative/T419204`, `t4bs/T582913`, `pendingbusiness/T726415`, `duganlabs/T639147`, `warrendugan/T748302`, `basenative/T815629`, `duganlabs/T904318`).

## Acceptance criteria

- [x] T7 (S): shared token map and test landed (`#276`).
- [x] T8 (M): shared landing consumes BaseNative tokens and components (`#293`).
- [x] T9 (S): `t4bs` and `pendingbusiness` upgraded to BaseNative 3.x (`#437`).
- [x] Brand contrast tests pass with no React/JSX and non-growing ds-lint baseline.

## Metrics

`libs/basenative` brand contrast tests and `apps/basenative-framework/workspace/design-system.baseline.json` (ongoing zero-raw-hex enforcement tracked in `E16` / `duganlabs/T904318`).

## Links

- ADR 0011 (100% BaseNative unification across all 11 domains & subdomains): `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- Design-system baseline: `docs/design-system/`
- Epics: `pm/EPICS.md`
