# F9 — Unify private.pendingbusiness.com on 100% BaseNative (retire 60 raw hexes + 3,623-line compat shim)

- status: proposed
- owner: tpm
- epic: E16
- cards: T726415
- priority: P1
- size: M
- lane: cao
- tier: 3
- worker: CAO +1
- depends_on: basenative/T419204
- source: Warren architectural mandate, via Chief, 2026-12-19 (CAO ADR 0011 + CDO brand-token spec)

## Problem

`apps/pendingbusiness/private/` currently carries 60 raw hex literals (including hardcoded dark accent `#8696ab`) and a 3,623-line `bn-components-compat.css` 3.3.0 shim outside `@basenative/*`, drifting from the canonical `pendingbusiness` domain brand block (`#475569`).

## Users

Owner operating `private.pendingbusiness.com` and visitors on `pendingbusiness.com`.

## Outcome

`private.pendingbusiness.com` consumes generated `pb` `--bn-*` slate tokens from the single domain brand config (`#475569`, derived dark accent `#808fa5`), deletes `bn-components-compat.css`, and renders 100% from BaseNative `AdminConsolePage` + `admin-table-toolbar`.

## Scope

In: Remove 60 raw hex literals and 3,623-line `bn-components-compat.css` from `apps/pendingbusiness/private/`; adopt generated `--bn-*` tokens with derived `#808fa5` dark accent; compose from `AdminConsolePage` + `admin-table-toolbar`; preserve PR #310 invariants (`role="alert"`, 0-CLS `#auth-status`).
Out: Plaid KEK re-wrap (`pendingbusiness/T8`) or backend API changes.

## Acceptance criteria

- [ ] Zero raw hex literals and zero `bn-components-compat.css` remain in `apps/pendingbusiness/private/`.
- [ ] `private.pendingbusiness.com` consumes generated `pb` `--bn-*` tokens from `#475569` with derived dark accent `#808fa5` (single-generator parity per CDO open-decision pick #1).
- [ ] PR #310 invariants preserved (`role="alert"`, 0-CLS `#auth-status`, `AdminConsolePage` + `admin-table-toolbar` composite).
- [ ] Signed-in views verified via `svc-test-owner` (`tools/auth/test-owner-check.mjs`) at 375x812 and 1280x800 in light and dark; CDO +1 obtained before merge.
- [ ] All unit/integration tests and repo CI pass (owner-free verification).

## Metrics

60 -> 0 raw hexes and 3,623 -> 0 lines of `bn-components-compat.css` in `apps/pendingbusiness/private/`.

## Links

- ADR 0011 (100% BaseNative unification): `docs/adr/0011-basenative-unification-zero-custom-ui.md`
- Architecture spec: `docs/architecture/basenative-unification.md`
- CDO brand-token spec: `/workspace/design-audit/basenative-unification-brand-token-spec.md`
- Epics: `pm/EPICS.md`
