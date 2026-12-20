# F40 — Live cutover Wave 2 and retire all remaining bespoke domain site folders

- status: accepted
- owner: tpm
- epic: E19
- cards: T920104
- priority: P0
- size: L
- lane: cto
- tier: 3
- worker: CTO +1
- depends_on: greenput/T920103
- source: Warren mandate, 2026-12-19

## Problem

After Wave 1 retires the first 5 business `www` folders, `warrendugan`, `duganlabs`, `pendingbusiness`, `t4bs`, `basenative`, `greenput`, and `apps/duganlabs-private` still have bespoke site folders and standalone Workers in `apps/`.

## Users

All visitors and owners of the remaining 6 DuganLabs domains.

## Outcome

All 11 domains serve live through GreenPut multi-tenant hosting, `apps/duganlabs-private` and ALL remaining bespoke `apps/<domain>/www` folders are deleted, and `tools/ci/no-new-business-apps.mjs` allowlist is tightened to platform workspaces only.

## Scope

In:
- Requires Warren's explicit production/DNS approval (`AGENTS.md` Guardrail #5).
- Cut over Cloudflare routes/Custom Hostnames for `warrendugan`, `duganlabs`, `pendingbusiness`, `t4bs`, `basenative`, and `greenput`.
- Verify live health, leads, Turnstile, Consent Mode v2, private passkey login, and BaseNative iOS-foundation visual parity across all 6 domains.
- Retire `apps/duganlabs-private` and delete ALL remaining bespoke `apps/<domain>/www` folders and standalone Workers.
- Tighten `tools/ci/no-new-business-apps.mjs` allowlist to platform workspaces only.

Out:
- Executing DNS/production mutations without Warren's explicit approval.

## Acceptance criteria

- [ ] Warren's explicit approval recorded before live Cloudflare DNS/route cutover and Worker retirement.
- [ ] All 11/11 domains serve live from GreenPut multi-tenant hosting with verified BaseNative iOS-foundation rendering.
- [ ] `apps/duganlabs-private` and all bespoke `apps/<domain>/www` folders removed from `main`.
- [ ] `tools/ci/no-new-business-apps.mjs` allowlist permits platform workspaces only and passes `guard.sh`.

## Metrics

11/11 domains live on GreenPut multi-tenant hosting; 0 bespoke `apps/<domain>/www` folders left in `apps/`.

## Links

- ADR 0012: `docs/adr/0012-basenative-builder-greenput-multitenant.md`
- Guard: `tools/ci/no-new-business-apps.mjs`
- Epics: `pm/EPICS.md`
