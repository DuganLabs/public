# ADR 0011 — 100% BaseNative Unification & Zero Custom UI Enforcement

- Status: **proposed**
- Date: 2026-12-19
- Owner: CAO (aligned with CDO brand-token spec & TPM `E16` board cards)
- Companion spec: [`docs/architecture/basenative-unification.md`](../architecture/basenative-unification.md)

## Context

DuganLabs operates 11 domains (`basenative`, `boxsized`, `duganlabs`, `greenput`, `hipowerinc`, `pendingbusiness`, `t4bs`, `theduganhouse`, `visitnorthwood`, `warrendugan`, `warrenmd`) across public `www` apex sites, `private.*` owner/app hosts, and platform properties (`apps/greenput-platform`, `apps/basenative-framework`).

While all 11 `apps/<domain>/www/content.json` files now derive WCAG 2.2 AA light/dark tokens via `libs/basenative/src/brand.js` (`deriveTheme`), five properties still carry rogue themes, hand-rolled CSS, or transitional BaseNative 3.3.0 compatibility shims:

1. **`t4bs.com` (`apps/t4bs/private/`)**: 197 raw CSS hex literals across `theme.css` (150), `styles.css` (25), and `bn-components-compat.css` (22) — renders a warm-obsidian (`#0C0B09`) + amber/gold palette instead of the domain's hot pink `#c4168a` (`#ed49ae` dark), with an unused `:root[data-theme="light"]` block.
2. **`pendingbusiness.com` (`apps/pendingbusiness/private/`)**: 60 raw CSS hex literals across `site/src/styles.css` (47) and `bn-components-compat.css` (13) — hardcodes dark accent `#8696ab` instead of `deriveTheme('#475569')` (`#808fa5`).
3. **`duganlabs.com` (`apps/duganlabs/private/`)**: 59 raw CSS hex literals across `pages/css/tokens.css` (55) and `pages/css/components.css` (4) — renders legacy amber (`#E8920A` / `#8a5200`) instead of indigo `#3730a3` (`#7981fa` dark).
4. **`warrendugan.com` (`apps/warrendugan/private/`)**: 25 raw CSS hex literals across `pages/css/tokens.css` (22) and `pages/css/base.css` (3) — renders a paper/ink palette (`#f3ede1` / `#1a1410`) plus 5 `--hue-*` chapter colours with zero crimson `#c8102e` (`#f84d55` dark).
5. **`greenput.com` (`apps/greenput-platform/workspace/apps/marketing/`)**: 19 raw CSS hex literals in `assets/css/gp4.css` (2,927 lines) + 3 in `platform/index.html`.

Additionally, `basenative.com` (`#f5c518`, light fill 1.57:1 requiring a mandatory 1px `#b28d00` ring at 3.03/3.13:1 per PR #433 and #446) must share one generated token contract across `www`, `private.basenative.com`, docs, and `@basenative/builder` / `@basenative/visual-builder`.

## Decision

1. **Single Domain Brand-Config Contract:** Each of the 11 domains owns exactly **one** `brand` configuration source of truth (`apps/<domain>/brand.json`, or the canonical `brand` block in `apps/<domain>/www/content.json` imported by `private.*`). No `private.*` app or subdomain may declare its own primary colour or unlayered `:root` brand overrides.
2. **One Token Emitter, Canonical Unprefixed BaseNative Roles (Reconciling `--bn-*`):** `@basenative/theme` wraps and becomes the single emitter of `deriveTheme()` / `withBrand()` (consolidating `libs/basenative/src/brand.js` without forking). Per **`basenative/T13` (PR #430)** and **`libs/basenative/TOKEN-MAP.md`**, **`--bn-*` is permanently retired** — the unified generator emits **canonical category-first BaseNative tokens** (`--color-tint`, `--color-tint-ring`, `--color-text-on-tint`, `--color-tint-strong`, `--color-tint-fill`, `--color-background`, `--color-background-grouped-2`, `--color-text-label`, `--color-text-label-2`, `--color-text-label-3`, `--color-border-separator`, `--color-border-separator-opaque`, `--color-focus-ring`, `--color-success-strong`, `--color-warning-strong`, `--color-danger-strong`, `--color-info-strong`, `--spacing-*`, `--size-target-min`). All WCAG 2.2 AA, OKLCH `±5°` hue-gate, and 1px ring validation rules from CDO's brand-token spec are enforced unconditionally on these canonical tokens.
3. **Four-Tier BaseNative Taxonomy & Pattern Extraction:** All UI across all 11 domains composes strictly from four BaseNative tiers — **Tier 1 Elements → Tier 2 Components → Tier 3 Composites → Tier 4 Page Templates** (`LandingPage`, `LegalProsePage`, `PasskeyAuthPage`, `AdminConsolePage`, `InteractiveAppPage`). Missing patterns from `libs/basenative`, `libs/greenput`, `apps/t4bs/private`, `apps/pendingbusiness/private`, and `apps/greenput-platform/marketing` are extracted into `@basenative/*` while keeping the core markers runtime within its lean `<= 10 KB` budget (opt-in composites/kits). Both `bn-components-compat.css` shims are deleted once `@basenative/components` parity lands.
4. **Zero Custom UI CI Guard (`tools/ci/brand-ui-guard.mjs`):** Wired into `tools/ci/guard.sh` with a ratcheting per-app baseline (modeled on DS009) that can only decrease toward `0` and never increase. Once all domain migrations complete, the guard flips to hard-blocking: zero raw hex/rgb/hsl literals outside generated token files, zero unlayered `:root` brand overrides, zero inline `style=` / `<style>` escape hatches, and zero custom app stylesheets outside `@basenative/*`.

## Open Decisions (Recommended Defaults)

| Decision | Options | Recommendation (CAO + CDO) |
|---|---|---|
| `pendingbusiness` dark accent | Derived `#808fa5` vs hardcoded `#8696ab` | **Adopt derived `#808fa5`** for 100% single-generator parity. |
| `t4bs` surface mode | Standard neutral `--color-background` (`#0b0c0e`) vs optional low-chroma `brand.surface: "tinted"` | **Default to standard neutral**; add `tinted` only if visual QA shows gameplay contrast/identity loss. |
| `warrendugan` chapter hues | Drop 5 `--hue-*` colours vs contrast-checked `--color-category-1..5` | **Drop chapter hues** in favour of crimson + neutrals unless Warren explicitly requests categorical tokens. |

## Consequences

- Every `www`, `private.*`, portal, and docs host under a domain automatically shares one WCAG 2.2 AA palette, typography scale, ring treatment, and dark-mode contract.
- Custom CSS debt (~360 raw CSS hex literals across 5 properties + 7,175 lines of `bn-components-compat.css`) is systematically eliminated and prevented from ever regrowing.
- `E16` PM cards (`basenative/T419204`, `t4bs/T582913`, `duganlabs/T639147`, `warrendugan/T748302`, `basenative/T815629`, `duganlabs/T904318`, plus a recommended dedicated `pendingbusiness` E16 card) map 1:1 to this ADR and its companion spec.

## Alternatives Considered

- **Emit `--bn-*` prefixed tokens alongside `--color-*`:** Rejected — violates `basenative/T13` (PR #430) and `libs/basenative/TOKEN-MAP.md`, which retired `--bn-*` to eliminate dual-token drift.
- **Per-subdomain theme overrides:** Rejected — directly causes the `www` vs `private.*` brand drift Warren flagged on `t4bs.com`, `duganlabs.com`, `warrendugan.com`, and `basenative.com`.

## Related

- [ADR 0001 — BaseNative is source of truth](0001-basenative-is-source-of-truth.md)
- [ADR 0008 — BaseNative / GreenPut boundary](0008-basenative-greenput-boundary.md)
- [ADR 0010 — Landing tokens map to BaseNative roles](0010-landing-tokens-map-to-basenative-roles.md)
- [ADR 0012 — BaseNative Builder & GreenPut Multi-Tenant Generator](0012-basenative-builder-greenput-multitenant.md)
- [`docs/architecture/basenative-unification.md`](../architecture/basenative-unification.md)
