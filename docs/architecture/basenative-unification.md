# Architecture Spec — 100% BaseNative Unification & Zero Custom UI Enforcement

- **ADR:** [ADR 0011](../adr/0011-basenative-unification-zero-custom-ui.md)
- **Baseline commit audited:** `83986316` (2026-12-19 PT)
- **PM Epics:** `E16` (100% BaseNative Unification), `E18` (True 100% Component Reuse & iOS-Foundation Visual Redesign)
- **Owners:** CAO (architecture, packages, CI guard), CDO (tokens, WCAG/visual QA), TPM (board cards), SEM (merges)

> [!NOTE]
> **E18 Implementation Status (2026-12-19, PRs `#513`, `#515`, `#516`, `#518`):**
> - **Reusable primitives (`libs/basenative/src/components.js`):** 12 pure-HTML semantic renderers (`bnNavbar`, `bnHero`, `bnCard`, `bnGroupedList`, `bnButton`, `bnBadge`, `bnField`, `bnAlert`, `bnSheet`, `bnFooter`, `bnSection`, `bnStatGrid`) using canonical unprefixed BaseNative custom properties and `data-bn` markers. `render.js`, `builder.js`, and `shell.js` compose strictly from them.
> - **iOS-foundation visual layer (`libs/basenative/src/styles.js`):** `@layer tokens,layout,components,states`, Liquid Glass translucent navbars, grouped/inset surface hierarchy, 11 Dynamic Type styles, `0.5px` hairlines, capsule buttons, >=44px touch targets, spring motion collapsing under `prefers-reduced-motion`, and light/dark + increased-contrast parity (guided by `docs/design-system/`).
> - **Explicit theme toggling (`libs/basenative/src/brand.js`):** `emitBrandCss()` emits `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }` plus a standalone `:root[data-theme="dark"]` block so `data-theme="light"|"dark"` toggles switch palettes across all 11 domains (including `private.duganlabs.com`).
> - **Real SVG brand marks (`builder.js`):** `resolveBrandMarkHtml()` renders registered SVG marks from `libs/basenative/src/marks/index.js` via `glyphSvg()` (with `esc()` XSS escaping and monogram fallback only for unknown custom tenants).
> - **CI Guard (`tools/ci/brand-ui-guard.mjs` + `tools/ci/brand-ui-baseline.json`):** Burned down from `hex=1,708` / `bnPrefix=3,079` to **`hex=148`, `bnPrefix=0`, `inlineStyle=20`, `rootBrandOverride=0`** across 20 remaining baseline files (`apps/t4bs/private` inline styles and raw hexes eliminated in `#513`).

---

## 1. Ground-Truth Inventory of Non-BaseNative UI/CSS/Theme Files (All 11 Domains)

Every path, line count, raw hex count (`#[0-9a-fA-F]{3,8}`), and inline `style=` / `<style>` count below was verified directly from `DuganLabs/public` at `83986316` (excluding test files and `pm/` board artifacts).

### 1.1 Domain Summary Across All 11 Domains

| Domain | `www` Status | `private.*` / Subdomain Status | Raw CSS Hexes | Compat Shim | Drift Summary | Severity / Effort |
|---|---|---|---:|---|---|---|
| `basenative.com` | Clean (`libs/basenative`) | `private.basenative.com` clean; `@basenative/builder` & `visual-builder` have package CSS (`builder.css`, `bn-canvas.css`) | 0 (app) | No | Must share single generated `#f5c518` + `#b28d00` 1px ring contract across `www`, `private.*`, docs, and builder | Medium / S |
| `boxsized.com` | Clean (`createTenant`) | Clean (`dl-boxsized`, shared passkey + `/pm`) | 0 | No | None — already on `libs/basenative` + `libs/greenput` | Clean |
| `duganlabs.com` | Clean (`createTenant`) | **Legacy custom site** at `apps/duganlabs/private/` | 59 | No | Amber `#E8920A` / `#8a5200` instead of indigo `#3730a3` (`#7981fa` dark); 6 custom CSS + 5 HTML files | High / M |
| `greenput.com` | Clean (`createTenant`) | **Custom marketing CSS** at `apps/greenput-platform/workspace/apps/marketing/` | 19 (+3 HTML) | No | 2,927-line `gp4.css` with 19 raw hexes; `tenant-site/src/render.ts` already uses `@basenative/*` | Medium / M |
| `hipowerinc.com` | Clean (`createTenant`) | Clean (`gp-hipowerinc`, `privateForm: true`, `#ffe600` + `#a39300` ring) | 0 | No | None — reference GreenPut tenant (migrates to Builder in `E17`) | Clean |
| `pendingbusiness.com` | Clean (`createTenant`) | **Custom app CSS + 3.3.0 shim** at `apps/pendingbusiness/private/` | 60 | **Yes** (3,623 L) | Hardcoded dark accent `#8696ab` vs derived `#808fa5`; 2,026-line `styles.css` + 5 HTML views | High / M |
| `t4bs.com` | Clean (`createTenant`) | **Custom game theme/CSS + 3.3.0 shim** at `apps/t4bs/private/` | 197 | **Yes** (3,552 L) | Warm obsidian `#0C0B09` + amber/gold instead of hot pink `#c4168a` (`#ed49ae` dark); unused `data-theme="light"` | Critical / M–L |
| `theduganhouse.com` | Clean (`createTenant`) | Clean (`dl-theduganhouse`) | 0 | No | None | Clean |
| `visitnorthwood.com` | Clean (`createTenant`) | Clean (`dl-visitnorthwood`) | 0 | No | None | Clean |
| `warrendugan.com` | Clean (`createTenant`) | **Legacy custom site** at `apps/warrendugan/private/` | 25 | No | Paper/ink (`#f3ede1`/`#1a1410`) + 5 `--hue-*` chapter colours; zero crimson `#c8102e` (`#f84d55` dark) | High / M |
| `warrenmd.com` | Clean (`createTenant`) | Clean (`dl-warrenmd`) | 0 | No | None | Clean |

**Totals:** 7 of 11 domains are 100% clean on `www` and `private.*`; 4 domains (`t4bs`, `pendingbusiness`, `duganlabs`, `warrendugan`) plus `apps/greenput-platform` marketing account for **360 raw CSS hex literals**, **7,175 lines of `bn-components-compat.css` shims**, and **49 non-BaseNative UI/CSS/HTML/JS files**.

### 1.2 Exact File-Level Non-BaseNative Inventory

| Domain | Repo Path | Lines | Hexes | Inline `style` | Renders / Role | Target BaseNative Replacement |
|---|---|---:|---:|---:|---|---|
| `t4bs` | `apps/t4bs/private/src/theme.css` | 335 | 150 | 0 | Obsidian/amber palette + `--t4bs-surface-*` + tile tokens | Generated `brand.t4bs.css` + semantic status tokens |
| `t4bs` | `apps/t4bs/private/src/styles.css` | 1259 | 25 | 0 | Game board, keypad, modals, layout | `InteractiveAppPage` + `game-board-shell` + `keypad-tile-grid` |
| `t4bs` | `apps/t4bs/private/src/bn-components-compat.css` | 3552 | 22 | 0 | Transitional 3.3.0 `[data-bn]` shim | **Delete** after `@basenative/components` parity |
| `t4bs` | `apps/t4bs/private/src/bn-trinity.css` | 8 | 0 | 0 | Local CSS bridge | **Delete** (replace with `@basenative/theme` entry) |
| `t4bs` | `apps/t4bs/private/index.html` | 130 | 8 | 2 | Game shell HTML + meta theme-color | `InteractiveAppPage` template |
| `t4bs` | `apps/t4bs/private/src/bn/views/layout.js` | 187 | 12 | 1 | Header/shell view with hardcoded colours | `site-header` + `game-board-shell` |
| `t4bs` | `apps/t4bs/private/functions/s/[id].js` | 167 | 20 | 2 | Shared-result SSR page with inline styles/hexes | Shared `@basenative/server` SSR card + generated tokens |
| `t4bs` | `apps/t4bs/private/functions/_shared/og.js` | 251 | 17 | 0 | Share OG SVG generator | Consume `brand.t4bs` JSON tokens (no hardcoded hexes) |
| `t4bs` | `apps/t4bs/private/src/components/help-modal.js` | 70 | 3 | 0 | Help modal with hex literals | `@basenative/components` `dialog` + canonical tokens |
| `t4bs` | `apps/t4bs/private/src/lib/confetti.js` | 71 | 6 | 0 | Canvas confetti palette | Read computed `--color-tint` / semantic tokens at runtime |
| `t4bs` | `apps/t4bs/private/src/lib/bn-components.js` | 266 | 0 | 1 | Local component adapter | Replace with `@basenative/components` |
| `t4bs` | `apps/t4bs/private/src/lib/dom.js` | 221 | 1 | 0 | DOM helper with 1 hex | Canonical token reference |
| `t4bs` | `apps/t4bs/private/src/lib/keyboard-layout.js` | 44 | 0 | 2 | Inline styles on keyboard rows | `@basenative/keyboard` + `keypad-tile-grid` CSS |
| `t4bs` | `apps/t4bs/private/src/lib/skip-link.js` | 39 | 1 | 0 | Skip link helper | Tier 1 `skip-link` element |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/src/styles.css` | 2026 | 47 | 2 | Full custom app stylesheet (`#8696ab` dark accent) | Generated `brand.pendingbusiness.css` + `AdminConsolePage` |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/src/bn-components-compat.css` | 3623 | 13 | 0 | Transitional 3.3.0 `[data-bn]` shim | **Delete** after `@basenative/components` parity |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/src/index.html` | 182 | 3 | 0 | Private landing HTML | `LandingPage` / `PasskeyAuthPage` |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/src/app.html` | 279 | 8 | 0 | Main finance console HTML | `AdminConsolePage` + `admin-table-toolbar` |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/src/account.html` | 128 | 3 | 0 | Account view HTML | `AdminConsolePage` |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/src/settings.html` | 162 | 3 | 0 | Settings view HTML | `AdminConsolePage` |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/src/welcome.html` | 97 | 3 | 0 | Onboarding welcome HTML | `AdminConsolePage` / `LandingPage` |
| `pendingbusiness` | `apps/pendingbusiness/private/workspace/apps/site/scripts/build.mjs` | 101 | 4 | 0 | Build script injecting theme hexes | Consume generated `brand.pendingbusiness.css` |
| `duganlabs` | `apps/duganlabs/private/pages/css/tokens.css` | 173 | 55 | 0 | Legacy amber `--brand: #E8920A` / `#8a5200` | **Delete**; consume generated `brand.duganlabs.css` (`#3730a3`) |
| `duganlabs` | `apps/duganlabs/private/pages/css/components.css` | 1363 | 4 | 3 | Legacy custom component CSS | `@basenative/components` + Tier 3 composites |
| `duganlabs` | `apps/duganlabs/private/pages/css/{reset,base,layout,utilities}.css` | 312 | 0 | 0 | Legacy CSS reset/layout/utilities | `@basenative/theme` + `layout-grid` |
| `duganlabs` | `apps/duganlabs/private/pages/{index,blog,blog-post,ecosystem,404}.html` | 586 | 10 | 0 | 5 legacy HTML pages (2 hex each) | `LandingPage` + `LegalProsePage` |
| `duganlabs` | `apps/duganlabs/private/pages/js/app.js` | 92 | 1 | 0 | Legacy page script | Canonical token / `@basenative/components` |
| `duganlabs` | `apps/duganlabs/private/pages/vendor/basenative/marketplace/card.js` | 115 | 0 | 1 | Vendored card with inline style | `@basenative/components` `card` |
| `warrendugan` | `apps/warrendugan/private/pages/css/tokens.css` | 56 | 22 | 0 | Paper/ink (`#f3ede1`/`#1a1410`) + 5 `--hue-*` | **Delete**; consume generated `brand.warrendugan.css` (`#c8102e`) |
| `warrendugan` | `apps/warrendugan/private/pages/css/base.css` | 85 | 3 | 0 | Custom base styles | `@basenative/theme` |
| `warrendugan` | `apps/warrendugan/private/pages/css/{reset,layout,components,chapters,motion,utilities}.css` | 685 | 0 | 0 | Custom legacy site stylesheets | `@basenative/components` + `LandingPage` / `LegalProsePage` |
| `warrendugan` | `apps/warrendugan/private/pages/{index,contact,ritual,404}.html` | 614 | 8 | 4 | 4 legacy HTML pages (2 hex, 1 inline style each) | `LandingPage` + `LegalProsePage` |
| `greenput` | `apps/greenput-platform/workspace/apps/marketing/assets/css/gp4.css` | 2927 | 19 | 0 | Custom marketing stylesheet | Generated `brand.greenput.css` + Tier 3 marketing composites |
| `greenput` | `apps/greenput-platform/workspace/apps/platform/index.html` | 34 | 3 | 0 | Platform shell meta hexes | Generated `brand.greenput.css` |

---

## 2. Single Domain Brand-Config Contract & Token-Naming Reconciliation

### 2.1 Canonical `brand` Schema (One Source of Truth per Domain)

Each domain maintains exactly one `brand` block (living in `apps/<domain>/www/content.json` and exported via `apps/<domain>/brand.json` or shared workspace import so both `www` and `private.*` read the exact same file):

```json
{
  "$schema": "https://basenative.com/schemas/brand-config.v1.json",
  "domain": "basenative.com",
  "brand": {
    "primary": "#f5c518",
    "secondary": null,
    "ring": null,
    "mark": "basenative",
    "surface": "neutral",
    "description": "20-160 character brand summary",
    "og": { "title": "<= 80 chars" }
  }
}
```

- `primary` (required, `#rrggbb`): Source brand colour.
- `secondary` (optional, `#rrggbb`): Explicit dark-mode accent (used by `greenput` `#6ee7b7`); validated against dark page `#0b0c0e` and dark card `#131418` (`>= 4.5:1` text / `>= 3:1` non-text).
- `ring` (optional, `#rrggbb`, PR #446): Optional light-mode 1px ring override; hard-validated at build time for `>= 3:1` contrast against page & card AND OKLCH hue within `±5°` of `primary`.
- `surface` (optional, `"neutral" | "tinted"`, default `"neutral"`): Reserved; all 11 domains start on `"neutral"`.

### 2.2 Token-Naming Reconciliation (`--bn-*` Retired per `basenative/T13` / PR #430)

CDO's initial draft used `--bn-*` shorthand for readability. Per **`basenative/T13` (PR #430)** and **`libs/basenative/TOKEN-MAP.md`**, **`--bn-*` is permanently retired** — the single BaseNative token sheet uses category-first unprefixed names. The unified `@basenative/theme` emitter therefore outputs **canonical BaseNative roles only** (zero `--bn-*` revival):

| Logical Role (CDO draft) | Canonical BaseNative Token (Emitted by `@basenative/theme`) | Validation Rule (WCAG 2.2 AA) |
|---|---|---|
| Accent fill | `--color-tint` | OKLCH lightness-stepped, `HUE_GATE <= ±5°`, `FILL_MAX_DE <= 10` |
| Accent 1px ring (light fills <3:1) | `--color-tint-ring` | Mandatory when `contrast(tint, page) < 3:1`; `>= 3:1` on page & card; opacity `1` even when disabled (#433) |
| Text on accent fill | `--color-text-on-tint` | `>= 4.5:1` on `--color-tint` (`#ffffff` or `#0c0c0e`) |
| Accent text / link colour | `--color-tint-strong` | `>= 4.5:1` on page & card (never paint body text with `--color-tint`) |
| Accent subtle fill | `--color-tint-fill` | Translucent surface tint derived from `--color-tint-strong` |
| Page surface / raised card | `--color-background` / `--color-background-grouped-2` | Light `#fbfbfa`/`#ffffff`; Dark `#0b0c0e`/`#131418` via `prefers-color-scheme: dark` |
| Primary / secondary / muted text | `--color-text-label` / `--color-text-label-2` / `--color-text-label-3` | `>= 4.5:1` on page & card |
| Subtle / control border | `--color-border-separator` / `--color-border-separator-opaque` | Control borders `>= 3:1` |
| Focus outline | `--color-focus-ring` | 2px outline `>= 3:1`, offset `3px` distinct from any 1px button ring |
| Status semantics (hue-stable) | `--color-success-strong`, `--color-warning-strong`, `--color-danger-strong`, `--color-info-strong` (+ `*-solid` / `*-ink`) | Hue-stable across all brands (never recoloured by brand primary) |
| Minimum target size | `--size-target-min` | `44px` (`2.75rem`) for primary controls; never below `24px` (WCAG 2.5.8) |

### 2.3 Generator & Build Contract (`pnpm brand:build`)

1. `@basenative/theme` absorbs/re-exports `deriveTheme()` from `libs/basenative/src/brand.js` (single implementation, zero forks).
2. `pnpm brand:build` reads each domain's single `brand` config, validates all WCAG/OKLCH/ring invariants, and emits `brand.<domain>.css` (plus marks/favicons/OG assets) consumed identically by `www`, `private.*`, docs, and builder hosts.
3. CI runs `pnpm brand:build --check` and fails on any hand-edit or drift.
4. During migration of `duganlabs/private` and `warrendugan/private`, short-lived legacy variable aliases (`--brand: var(--color-tint)`) are permitted only until legacy CSS files are deleted in the same epic.

### 2.4 Domain-Specific Resolution for the Four Drifting Domains

- **`t4bs.com` (`#c4168a`):** Retire `#0C0B09` obsidian and amber/gold; adopt canonical light/dark surfaces and `#c4168a` / `#ed49ae` accent. Map game tile states to hue-stable semantics (`exact → --color-success-strong`, `present → --color-warning-strong`, `absent → --color-background-grouped-2` + muted text, `ALL IN` border `→ --color-danger-strong` `>= 3:1` per #441), always paired with non-colour cues. Remove unused `:root[data-theme="light"]` and delete `bn-components-compat.css`.
- **`duganlabs.com` (`#3730a3`):** Replace `apps/duganlabs/private/pages/css/tokens.css` amber (`#E8920A`) with generated indigo (`#3730a3` light / `#7981fa` dark).
- **`warrendugan.com` (`#c8102e`):** Replace `apps/warrendugan/private/pages/css/tokens.css` paper/ink with canonical neutral surfaces and crimson (`#c8102e` light / `#f84d55` dark). Drop the 5 `--hue-*` chapter colours unless Warren explicitly opts for generated contrast-checked `--color-category-1..5`.
- **`basenative.com` (`#f5c518`):** Enforce mandatory 1px `#b28d00` ring (3.03/3.13:1) in light mode with disabled ring opacity `1` (#433), `#836700` strong link (5.19:1), and unringed `#f5c518` in dark mode (12.00:1) identically across `www`, `private.basenative.com`, docs, and `@basenative/builder` / `@basenative/visual-builder`.
- **`pendingbusiness.com` (`#475569`):** Adopt derived dark accent `#808fa5` (5.95/5.60:1) over hardcoded `#8696ab`, migrate `styles.css` onto canonical tokens + `AdminConsolePage`, and delete `bn-components-compat.css`.

---

## 3. Four-Tier `@basenative/*` Extraction Plan

BaseNative 3.3.1 (`apps/basenative-framework/workspace/packages/components/src/registry.js`) already ships 52+ registered components (`accordion`, `alert`, `app-bar`, `app-shell`, `avatar`, `badge`, `breadcrumb`, `button`, `calendar`, `card`, `checkbox`, `choice-group`, `code-block`, `combobox`, `command-palette`, `datagrid`, `dialog`, `divider`, `drawer`, `dropdown-menu`, `empty-state`, `field`, `form`, `hero`, `input`, `layout-grid`, `list-group`, `multiselect`, `pagination`, `pipeline`, `popover`, `progress`, `radio`, `rating`, `search-field`, `segmented-control`, `select`, `sidebar`, `site-footer`, `skeleton`, `spinner`, `stepper`, `table`, `tabs`, `tag`, `textarea`, `theme-toggle`, `toast`, `toggle`, `toolbar`, `tooltip`, `tree`, `virtualizer`) plus `@basenative/keyboard`, `@basenative/admin`, `@basenative/builder`, `@basenative/visual-builder`, `@basenative/tenant`, `@basenative/theme`.

To reach **zero custom UI** while preserving the **`<= 10 KB` core markers budget**, extractions are split into lean core primitives plus opt-in composites/kits:

| Tier | New / Promoted Package Export | Source Pattern Being Promoted | Slots / Props / Token Boundary | Budget Tier |
|---|---|---|---|---|
| **1 — Elements** | `button` (ring/disabled/busy parity) | `libs/basenative/src/styles.js` `.btn` (#433/#446) | `variant`, `busy`, `disabled`; uses `--color-tint`, `--color-tint-ring`, `--color-text-on-tint` | Core |
| **1 — Elements** | `link`, `skip-link` | `libs/basenative` `.skip`, `apps/t4bs/private/src/lib/skip-link.js` | `href`, `targetId`; uses `--color-tint-strong`, `--color-focus-ring` | Core |
| **1 — Elements** | `prose` | `libs/basenative/src/styles.js` `.prose` (#436) | `padding-block` + `.wrap` inline padding; typography tokens only | Core |
| **2 — Components** | `alert` warning `role="alert"` parity | PR #437 adapter | `tone="info\|success\|warning\|danger"`, live region | Core |
| **2 — Components** | `status-indicator` | `apps/pendingbusiness/private` status pills & badges | `state`, `label`, non-colour icon slot; semantic status tokens | Core |
| **2 — Components** | `turnstile-slot` | `libs/greenput/src/turnstile.js` widget container | `siteKey`, `theme="auto"`, reserved min-height (0-CLS) | Opt-in kit |
| **2 — Components** | `keypad-tile-grid` | `apps/t4bs/private` board + `@basenative/keyboard` | `rows`, `cols`, `tiles[]`, `keyStates`, `onKey`; semantic tile tokens + non-colour cues | Opt-in game kit |
| **3 — Composites** | `site-header` | `libs/basenative` nav + mark + CTA/login | `brandMark`, `navItems[]`, `actions` slot | Opt-in composite |
| **3 — Composites** | `site-footer` (legal + CMP trigger) | `libs/basenative` footer + `libs/greenput` CMP link | `legalLinks[]`, `onPrivacySettings`, `copyright` | Opt-in composite |
| **3 — Composites** | `lead-capture-form` | `libs/greenput` lead/signup form + Turnstile | `fields[]`, `services[]`, `consentText`, `action`, `turnstileSiteKey` (pure UI; submit handler injected by caller — **ADR 0008 safe**) | Opt-in composite |
| **3 — Composites** | `consent-banner` & `consent-modal` | `libs/greenput/src/cmp.js` UI layer | `categories[]`, `policyUrl`, `onSave` callback (no GreenPut logic inside BaseNative) | Opt-in composite |
| **3 — Composites** | `passkey-auth-card` | `libs/basenative/src/auth/` login card | `#passkey-btn`, 0-CLS reserved `#auth-status`, unsupported fallback | Opt-in composite |
| **3 — Composites** | `admin-table-toolbar` | `apps/pendingbusiness/private` filter/search/bulk bar | `search`, `filters[]`, `actions` slot, `count` | Opt-in admin kit |
| **3 — Composites** | `game-board-shell` | `apps/t4bs/private/src/bn/views/layout.js` | `header`, `hud`, `board`, `keyboard`, `modal` slots; 100svh mobile fit | Opt-in game kit |
| **3 — Composites** | Marketing blocks: `pricing-grid`, `service-list`, `testimonial-strip`, `faq-accordion`, `contact-card` | `apps/greenput-platform/workspace/apps/marketing` & `tenant-site` | Structured JSON props only; zero raw HTML/CSS slots | Opt-in marketing kit |
| **4 — Page Templates** | `LandingPage`, `LegalProsePage`, `PasskeyAuthPage`, `AdminConsolePage`, `InteractiveAppPage` | Shared across all 11 domains + GreenPut tenant sites | Fixed landmark structure (`<header>`, `<main id="main">`, `<footer>`), `skip-link`, `wrap` inline padding | Opt-in templates |

**Compat Shim Retirement:** Restoring the missing `[data-bn]` rules (or migrating consumers to canonical `@basenative/components` 3.3.x selectors) enables deleting both `apps/t4bs/private/src/bn-components-compat.css` (3,552 lines) and `apps/pendingbusiness/private/workspace/apps/site/src/bn-components-compat.css` (3,623 lines).

---

## 4. Zero Custom UI CI Guard Design (`tools/ci/brand-ui-guard.mjs`)

Integrated directly into `tools/ci/guard.sh` (alongside `tools/ci/gtm-snippet-guard.mjs` and `pnpm repo-index --check`):

### 4.1 Checks Performed
1. **Raw colour literals:** Flags any `#[0-9a-fA-F]{3,8}`, `rgb(`, `rgba(`, `hsl(`, `hsla(`, or `oklch(` literal in `apps/<domain>/**/*.{css,html,js,mjs,ts,tsx}` and `apps/greenput-platform/workspace/apps/**/*.{css,html,ts,tsx}`.
2. **Unlayered `:root` brand overrides:** Flags any `:root` or `[data-theme]` block setting `--color-tint*`, `--brand*`, `--accent*`, or `--bn-*` outside generated `brand.<domain>.css`.
3. **Inline styles:** Flags `style=` attributes and `<style>` tags in app HTML/JS/TS templates.
4. **New custom stylesheets:** Blocks adding any new `.css` file under `apps/<domain>/**` (only generated `brand.<domain>.css` is permitted).
5. **Retired `--bn-*` tokens:** Hard-fails on any new `--bn-` custom property declaration anywhere in the repo (enforcing `basenative/T13`).
6. **Brand build freshness:** Runs `pnpm brand:build --check` to verify generated `brand.<domain>.css` matches each domain's single `brand` config and passes WCAG 2.2 AA contrast + `±5°` OKLCH hue + 1px ring checks.

### 4.2 Ratcheting Allowlist & Exemptions
- **Baseline file:** `tools/ci/brand-ui-baseline.json` records current counts per file (e.g., `apps/t4bs/private/src/theme.css: { hex: 150 }`).
- **Ratchet rule (DS009 pattern):** If a file's count **increases** or a **new** file violates any rule, CI **fails immediately**. When a PR reduces a file's count, the PR must lower the baseline entry (or remove it at `0`). Baseline can only shrink to `0`.
- **Permanent exemptions:**
  - `apps/basenative-framework/workspace/packages/**` (BaseNative design system source itself)
  - Generated `**/brand.*.css` and `**/brand/assets.generated.js`
  - Test fixtures (`**/*.test.*`, `**/tests/**`)
- **Temporary exemption (removed upon `E16` completion):** `libs/basenative/src/styles.js` (base fallback sheet while `@basenative/theme` consolidation completes).
- **Failure message format:**
  `FAIL [brand-ui-guard] apps/t4bs/private/src/theme.css: hex count 151 exceeds baseline 150 (+1). Use canonical BaseNative tokens (--color-*) from brand.t4bs.css instead of raw colours. See docs/adr/0011-basenative-unification-zero-custom-ui.md.`

---

## 5. 1:1 PM Epic & Card Decomposition (`E16`)

Maps 1:1 to TPM's persisted `groom-52` cards, plus one recommended split card for `pendingbusiness/pm` (`groom-53`):

| Order | Persisted Card ID | Brief | Lane | Size | Dependencies | Concrete Acceptance Criteria |
|---:|---|---|---|---|---|---|
| 1 | `basenative/T419204` | `F13` | `cao` + `cdo` | M | None | Single `brand` config contract + `@basenative/theme` canonical unprefixed emitter (`--color-*`, zero `--bn-*`) + `pnpm brand:build --check` + `basenative.com` `www`/`private`/docs/builder unified on `#f5c518` + 1px `#b28d00` ring (#433/#446). |
| 2 | `duganlabs/T904318` | `F38` | `cao` | S | `basenative/T419204` | `tools/ci/brand-ui-guard.mjs` wired into `tools/ci/guard.sh` with ratcheting `brand-ui-baseline.json`, hard-blocking new raw hexes, unlayered `:root` overrides, `--bn-*` revival, inline `style=`, and new app `.css` files; unit tests green. |
| 3 | `basenative/T815629` | `F14` | `cao` + `cdo` | M | `basenative/T419204` | Extract missing Tier 1–4 primitives/composites/templates (`skip-link`, `prose`, `status-indicator`, `turnstile-slot`, `keypad-tile-grid`, `site-header`, `site-footer`, `lead-capture-form`, `consent-banner/modal`, `passkey-auth-card`, `admin-table-toolbar`, `game-board-shell`, 5 marketing blocks, 5 Page Templates) into `@basenative/*` within core `<= 10 KB` budget; restore `[data-bn]` parity. |
| 4 | `t4bs/T582913` | `F5` | `cao` + `cdo` | M | `basenative/T815629` | Migrate `apps/t4bs/private` off 197 raw CSS hexes & warm-obsidian theme onto generated `brand.t4bs.css` (`#c4168a` / `#ed49ae`) + `InteractiveAppPage` + `game-board-shell` + `keypad-tile-grid`; delete `theme.css` & `bn-components-compat.css`; CDO visual QA +1 (light & dark, 375px & 1280px). |
| 5 | `duganlabs/T639147` | `F37` | `cao` + `cdo` | S | `basenative/T815629` | Migrate `apps/duganlabs/private` off 59 raw CSS hexes & amber `#E8920A` onto generated `brand.duganlabs.css` (`#3730a3` / `#7981fa`) + `LandingPage`/`LegalProsePage`; delete legacy `pages/css/*.css`; CDO visual QA +1. |
| 6 | `warrendugan/T748302` | `F3` | `cao` + `cdo` | S | `basenative/T815629` | Migrate `apps/warrendugan/private` off 25 raw CSS hexes & paper/ink onto generated `brand.warrendugan.css` (`#c8102e` / `#f84d55`) + `LandingPage`/`LegalProsePage`; resolve chapter hues per open decision; delete legacy `pages/css/*.css`; CDO visual QA +1. |
| 7 | **Recommended new card: `pendingbusiness/pm` (for `groom-53`)** | `E16` PB Unification | `cao` + `cdo` | M | `basenative/T815629` | Migrate `apps/pendingbusiness/private` off 60 raw CSS hexes & hardcoded `#8696ab` onto generated `brand.pendingbusiness.css` (derived `#808fa5`) + `AdminConsolePage` + `admin-table-toolbar` + `status-indicator`; delete `styles.css` & `bn-components-compat.css`; CDO visual QA +1. |
| 8 | *(Final step in `duganlabs/T904318` or `basenative/T815629`)* | `E16` Closeout | `cao` + `cdo` | S | Cards 4–7 | Migrate `apps/greenput-platform` marketing `gp4.css` (19 hexes) onto Tier 3 marketing blocks; zero out `brand-ui-baseline.json`; flip `brand-ui-guard.mjs` to strict zero-baseline mode across all 11 domains. |
