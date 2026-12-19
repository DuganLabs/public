# BaseNative design tokens

The complete token catalog distilled from `@basenative/ios@2.3.2` and `@basenative/platform@2.1.0`.
[`tokens.json`](tokens.json) is the machine-readable twin: it holds every declaration from both
packages' token sheets (268 iOS + 2,962 platform, verbatim and in source order), grouped by context,
plus the full platform kit extract (`data/tokens.json`) and the iOS token data with its provenance
maps. The appendix at the end of this file prints every one of those declarations as tables.

**Naming.** The packages used `--bn-ios-*` and `--bn-plat-*`. `--bn-*` is retired in the repo
(`libs/basenative/TOKEN-MAP.md`, ADR 0011). Those prefixed names appear here only as **source
names**, shortened to the part after the prefix (for example `color-bg` = `--bn-ios-color-bg`). New
CSS uses the canonical unprefixed names in [Canonical token mapping](#canonical-token-mapping).

## 1. Token groups

| Group | iOS foundation (`@basenative/ios`) | Platform kit (`@basenative/platform`) |
|---|---|---|
| Colour | 36 roles: system palette, labels, plain and grouped backgrounds, fills, separators, link; light and dark | Kit colours for iOS and macOS (accents, backgrounds incl. elevated and grouped, labels, fills, separators, overlays, grays, miscellaneous component colours), aliases, vibrant variants, increased-contrast variants |
| Typography | 11 Dynamic Type styles × size/leading/weight/tracking + shorthand; text and display families | Kit text styles incl. emphasized variants, weights, Dynamic Type sizes xSmall–AX5, loose/tight leading, device overrides |
| Spacing and layout | 8 spacing steps, margins, safe areas, hairline, scroll edge | Margins, readable width, status/home indicator, dock, activity view, menus, sheet, grabber, popover, app icon dimensions |
| Radii | 10-step radius scale | Kit control radii and component radii |
| Materials | 4 glass materials × blur, saturate, backdrop, tint, highlight, shadow | Liquid Glass parameters, frost radii, blend modes, macOS materials |
| Motion | 4 presets × duration, curve, shorthand | None (kits define no motion) |
| Fold and breakpoints | 7 breakpoints, 5 fold tokens | Device axes for iPad and Duo variants |
| Controls | — | macOS/iOS control-size tokens for mini, small, medium, large, xl |

## 2. Contexts (axes)

Platform tokens vary by context. In `tokens.json`, `platform.contexts[]` lists each block with
`platform` (`ios`/`macos`), `scheme` (`light`/`dark`), `contrast` (`default`/`more`), optional
`axes` (`device=`, `type=`, `leading=`, `control=`), the original `selector`, and the `media` query.

| Axis | Attribute | Values | Default |
| Platform | `data-bn-platform` | `ios`, `macos` | iOS |
| Scheme | `data-theme`, `prefers-color-scheme` | `light`, `dark` | light; dark follows the OS unless `data-theme="light"` |
| Contrast | `data-bn-contrast`, `prefers-contrast: more` | `more`, `default` | default |
| Dynamic Type | `data-bn-type` | `xsmall` … `xxxlarge`, `ax1` … `ax5` | `large` |
| Leading | `data-bn-leading` | `loose`, `tight` | standard |
| Device | `data-bn-device` | `iphone`, `ipad`, `duo-inner-landscape`, `duo-inner-portrait`, `duo-outer-landscape`, `duo-outer-portrait` | `iphone` |
| Control size | `data-bn-control` | `mini`, `small`, `medium`, `large`, `xl` | `medium` |

The iOS foundation has three blocks: light `:root`, dark under `prefers-color-scheme: dark` on
`:root:not([data-theme="light"])`, and `[data-theme="dark"]`.

## 3. Semantic colours

### 3.1 iOS foundation roles (classic UIColor values)

| Role (source) | Light | Dark | Canonical role |
| `color-label` | `#000000` | `#ffffff` | `--color-text-label` |
| `color-label-secondary` | `rgb(60 60 67 / 0.6)` | `rgb(235 235 245 / 0.6)` | `--color-text-label-2` |
| `color-label-tertiary` | `rgb(60 60 67 / 0.3)` | `rgb(235 235 245 / 0.3)` | `--color-text-label-3` |
| `color-label-quaternary` | `rgb(60 60 67 / 0.18)` | `rgb(235 235 245 / 0.16)` | `--color-text-label-4` |
| `color-placeholder` | `rgb(60 60 67 / 0.3)` | `rgb(235 235 245 / 0.3)` | `--color-text-label-placeholder` |
| `color-bg` | `#ffffff` | `#000000` | `--color-background` |
| `color-bg-secondary` | `#f2f2f7` | `#1c1c1e` | `--color-background-2` |
| `color-bg-tertiary` | `#ffffff` | `#2c2c2e` | `--color-background-3` |
| `color-bg-grouped` | `#f2f2f7` | `#000000` | `--color-background-grouped` |
| `color-bg-grouped-secondary` | `#ffffff` | `#1c1c1e` | `--color-background-grouped-2` |
| `color-bg-grouped-tertiary` | `#f2f2f7` | `#2c2c2e` | `--color-background-grouped-3` |
| `color-fill` | `rgb(120 120 128 / 0.2)` | `rgb(120 120 128 / 0.36)` | `--color-fill` |
| `color-fill-secondary` | `rgb(120 120 128 / 0.16)` | `rgb(120 120 128 / 0.32)` | `--color-fill-2` |
| `color-fill-tertiary` | `rgb(118 118 128 / 0.12)` | `rgb(118 118 128 / 0.24)` | `--color-fill-3` |
| `color-fill-quaternary` | `rgb(116 116 128 / 0.08)` | `rgb(118 118 128 / 0.18)` | `--color-fill-4` |
| `color-separator` | `rgb(60 60 67 / 0.29)` | `rgb(84 84 88 / 0.6)` | `--color-border-separator` |
| `color-separator-opaque` | `#c6c6c8` | `#38383a` | `--color-border-separator-opaque` |
| `color-link` | `#007aff` | `#0a84ff` | `--color-tint` (brand-derived in BaseNative) |

System palette (light / dark): blue `#007aff` / `#0a84ff`, green `#34c759` / `#30d158`, indigo
`#5856d6` / `#5e5ce6`, orange `#ff9500` / `#ff9f0a`, pink `#ff2d55` / `#ff375f`, purple `#af52de` /
`#bf5af2`, red `#ff3b30` / `#ff453a`, teal `#5ac8fa` / `#64d2ff`, yellow `#ffcc00` / `#ffd60a`, mint
`#00c7be` / `#66d4cf`, cyan `#32ade6` / `#64d2ff`, brown `#a2845e` / `#ac8e68`, gray `#8e8e93` /
`#8e8e93`, gray-2 `#aeaeb2` / `#636366`, gray-3 `#c7c7cc` / `#48484a`, gray-4 `#d1d1d6` / `#3a3a3c`,
gray-5 `#e5e5ea` / `#2c2c2e`, gray-6 `#f2f2f7` / `#1c1c1e`. Canonical: `--palette-system-*`.

### 3.2 Platform kit accents (iOS 27 / macOS 27 kit)

| Accent (source) | Light | Dark | Light, increased contrast | Dark, increased contrast |
|---|---|---|---|---|
| `color-accents-blue` | `rgb(0, 136, 255)` | `rgb(0, 145, 255)` | `rgb(0, 114, 214)` | `rgb(41, 163, 255)` |
| `color-accents-brown` | `rgb(172, 127, 94)` | `rgb(183, 138, 102)` | `rgb(149, 107, 77)` | `rgb(196, 159, 130)` |
| `color-accents-cyan` | `rgb(0, 192, 232)` | `rgb(60, 211, 254)` | `rgb(0, 124, 150)` | `rgb(101, 220, 254)` |
| `color-accents-green` | `rgb(52, 199, 89)` | `rgb(48, 209, 88)` | `rgb(35, 134, 60)` | `rgb(81, 216, 115)` |
| `color-accents-indigo` | `rgb(97, 85, 245)` | `rgb(109, 124, 255)` | `rgb(61, 46, 243)` | `rgb(150, 161, 255)` |
| `color-accents-mint` | `rgb(0, 200, 179)` | `rgb(0, 218, 195)` | `rgb(0, 129, 115)` | `rgb(4, 255, 228)` |
| `color-accents-orange` | `rgb(255, 141, 40)` | `rgb(255, 146, 48)` | `rgb(183, 86, 0)` | `rgb(255, 167, 89)` |
| `color-accents-pink` | `rgb(255, 45, 85)` | `rgb(255, 55, 95)` | `rgb(229, 0, 44)` | `rgb(255, 96, 128)` |
| `color-accents-purple` | `rgb(203, 48, 224)` | `rgb(219, 52, 242)` | `rgb(197, 33, 219)` | `rgb(226, 90, 244)` |
| `color-accents-red` | `rgb(255, 56, 60)` | `rgb(255, 66, 69)` | `rgb(229, 0, 5)` | `rgb(255, 107, 109)` |
| `color-accents-teal` | `rgb(0, 195, 208)` | `rgb(0, 210, 224)` | `rgb(0, 128, 137)` | `rgb(10, 240, 255)` |
| `color-accents-yellow` | `rgb(255, 204, 0)` | `rgb(255, 214, 0)` | `rgb(143, 114, 0)` | `rgb(255, 221, 41)` |

The kit accents are identical on iOS and macOS in the default modes. macOS adds `color-accents-vibrant-*` variants (appendix A.2.1).

### 3.3 Platform kit surfaces, labels, fills, separators

| Source | iOS light | iOS dark | macOS light | macOS dark |
|---|---|---|---|---|
| `color-backgrounds-grouped-primary` | `rgb(242, 242, 247)` | `rgb(0, 0, 0)` | — | — |
| `color-backgrounds-grouped-primary-elevated` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | — | — |
| `color-backgrounds-grouped-secondary` | `rgb(255, 255, 255)` | `rgb(28, 28, 30)` | — | — |
| `color-backgrounds-grouped-secondary-elevated` | `rgb(255, 255, 255)` | `rgb(44, 44, 46)` | — | — |
| `color-backgrounds-grouped-tertiary` | `rgb(242, 242, 247)` | `rgb(44, 44, 46)` | — | — |
| `color-backgrounds-grouped-tertiary-elevated` | `rgb(242, 242, 247)` | `rgb(58, 58, 60)` | — | — |
| `color-backgrounds-primary` | `rgb(255, 255, 255)` | `rgb(0, 0, 0)` | — | — |
| `color-backgrounds-primary-elevated` | `rgb(255, 255, 255)` | `rgb(28, 28, 30)` | — | — |
| `color-backgrounds-secondary` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | — | — |
| `color-backgrounds-secondary-elevated` | `rgb(242, 242, 247)` | `rgb(44, 44, 46)` | — | — |
| `color-backgrounds-tertiary` | `rgb(255, 255, 255)` | `rgb(44, 44, 46)` | — | — |
| `color-backgrounds-tertiary-elevated` | `rgb(255, 255, 255)` | `rgb(58, 58, 60)` | — | — |
| `color-fills-primary` | `rgba(120, 120, 120, 0.2)` | `rgba(120, 120, 128, 0.361)` | — | — |
| `color-fills-quaternary` | `rgba(116, 116, 128, 0.078)` | `rgba(118, 118, 128, 0.18)` | — | — |
| `color-fills-secondary` | `rgba(120, 120, 128, 0.161)` | `rgba(120, 120, 128, 0.322)` | — | — |
| `color-fills-tertiary` | `rgba(118, 118, 128, 0.122)` | `rgba(118, 118, 128, 0.239)` | — | — |
| `color-fills-vibrant-primary` | `rgb(204, 204, 204)` | `rgb(51, 51, 51)` | — | — |
| `color-fills-vibrant-secondary` | `rgb(224, 224, 224)` | `rgb(31, 31, 31)` | — | — |
| `color-fills-vibrant-tertiary` | `rgb(237, 237, 237)` | `rgb(18, 18, 18)` | — | — |
| `color-grays-black` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` |
| `color-grays-gray` | `rgb(142, 142, 147)` | `rgb(142, 142, 147)` | `rgb(142, 142, 147)` | `rgb(152, 152, 159)` |
| `color-grays-gray-2` | `rgb(174, 174, 178)` | `rgb(99, 99, 102)` | — | — |
| `color-grays-gray-3` | `rgb(199, 199, 204)` | `rgb(72, 72, 74)` | — | — |
| `color-grays-gray-4` | `rgb(209, 209, 214)` | `rgb(58, 58, 60)` | — | — |
| `color-grays-gray-5` | `rgb(229, 229, 234)` | `rgb(44, 44, 46)` | — | — |
| `color-grays-gray-6` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | — | — |
| `color-grays-white` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` |
| `color-labels-primary` | `rgb(0, 0, 0)` | `rgb(255, 255, 255)` | `rgba(0, 0, 0, 0.851)` | `rgba(255, 255, 255, 0.851)` |
| `color-labels-quaternary` | `rgba(60, 60, 67, 0.18)` | `rgba(235, 235, 245, 0.161)` | `rgba(0, 0, 0, 0.102)` | `rgba(255, 255, 255, 0.102)` |
| `color-labels-secondary` | `rgba(60, 60, 67, 0.6)` | `rgba(235, 235, 245, 0.698)` | `rgba(0, 0, 0, 0.502)` | `rgba(255, 255, 255, 0.549)` |
| `color-labels-tertiary` | `rgba(60, 60, 67, 0.302)` | `rgba(235, 235, 245, 0.302)` | `rgba(0, 0, 0, 0.251)` | `rgba(255, 255, 255, 0.251)` |
| `color-labels-vibrant-controls-primary` | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` | — | — |
| `color-labels-vibrant-controls-secondary` | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` | — | — |
| `color-labels-vibrant-controls-tertiary` | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` | — | — |
| `color-labels-vibrant-primary` | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` | — | — |
| `color-labels-vibrant-quaternary` | `rgb(217, 217, 217)` | `rgb(38, 38, 38)` | — | — |
| `color-labels-vibrant-secondary` | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` | — | — |
| `color-labels-vibrant-tertiary` | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` | — | — |
| `color-overlays-activity-view-controller` | `rgba(0, 0, 0, 0.2)` | `rgba(0, 0, 0, 0.29)` | — | — |
| `color-overlays-default` | `rgba(0, 0, 0, 0.2)` | `rgba(0, 0, 0, 0.478)` | — | — |
| `color-separators-non-opaque` | `rgba(0, 0, 0, 0.122)` | `rgba(255, 255, 255, 0.169)` | — | — |
| `color-separators-opaque` | `rgb(198, 198, 200)` | `rgb(56, 56, 58)` | — | — |
| `color-separators-vibrant` | `rgb(230, 230, 230)` | `rgb(26, 26, 26)` | — | — |

Platform aliases (`color-bg`, `color-label`, `color-fill-*`, `color-separator`, `color-overlay`,
`color-accent`) point at these kit colours with `var()`; macOS maps `color-bg` to the window
background. Miscellaneous component colours (buttons, segmented control, tables, tab bar, sidebar,
tooltips, scrollbars) are in appendix A.2.1.

## 4. Typography

- Families. iOS foundation: text `-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue',
  system-ui, sans-serif`; display the same with `'SF Pro Display'`. Platform kit:
  `"SF Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`. No font files are
  shipped. Canonical: `--font-family-text`, `--font-family-display`, `--font-family-sans`.
- The eleven Dynamic Type styles of the iOS foundation are tabulated in
  [`ios-posture.md` §8](ios-posture.md#8-typography-rhythm). Canonical names follow
  `--font-<style>-size|leading|weight|tracking|family`.
- Platform kit weights: regular 400, medium 510, semibold 590, bold 700, heavy 800.
- The platform kit stores sizes and leading in `px` at the default Dynamic Type size; the iOS
  foundation stores `rem` sizes and unitless leading. Prefer `rem` in BaseNative so text scales.
- Dynamic Type sizes, leading variants, emphasized styles, and macOS styles: appendix A.2.2, A.4,
  A.5.

## 5. Spacing, layout, and hairlines

| Source (iOS foundation) | Value | Canonical |
|---|---|---|
| `space-1` … `space-8` | 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5rem | `--spacing-1` … `--spacing-8` |
| `margin` | 1rem | `--spacing-margin` |
| `margin-wide` | 1.25rem | `--spacing-margin-wide` |
| `safe-top/right/bottom/left` | `env(safe-area-inset-*, 0px)` | `--spacing-safe-*` |
| `hairline` | 0.5px | `--size-hairline` |
| `scroll-edge` | 1.25rem | — (component value) |
| `scroll-edge-fade` | `linear-gradient(to bottom, <bg>, transparent)` | — (component value) |

Platform dimension tokens (activity view, menus, sheet, grabber, popover, app icon, status bar, home
indicator, dock, readable width, margins) are in appendix A.2.4 and A.3.

## 6. Radii

| Source (iOS foundation) | Value | Canonical |
|---|---|---|
| `radius-none` | 0 | `--size-radius-none` |
| `radius-xs` | 0.25rem | `--size-radius-xs` |
| `radius-sm` | 0.5rem | `--size-radius-sm` |
| `radius-md` | 0.625rem | `--size-radius-md` |
| `radius-lg` | 0.75rem | `--size-radius-lg` |
| `radius-xl` | 1rem | `--size-radius-xl` |
| `radius-2xl` | 1.25rem | `--size-radius-2xl` |
| `radius-3xl` | 1.5rem | `--size-radius-3xl` |
| `radius-4xl` | 1.75rem | `--size-radius-4xl` |
| `radius-pill` | 9999px | `--size-radius-pill` |

Component radii from the platform kit: capsule 1000px, segmented track 100px, alert 34px, sheet top
38px / bottom 58px, activity view top 38px, grouped list 10px, fields 10px, widget 22px. The repo
also has `--size-radius-container`, `--size-radius-control`, and `--size-radius-sheet`.

## 7. Elevation, blur, vibrancy, and materials

| Material | Blur | Saturate | Light tint | Dark tint |
|---|---|---|---|---|
| Ultra-thin | 8px | 160% | `rgb(255 255 255 / 0.35)` | `rgb(28 28 30 / 0.35)` |
| Thin | 12px | 170% | `rgb(255 255 255 / 0.45)` | `rgb(28 28 30 / 0.45)` |
| Regular | 20px | 180% | `rgb(255 255 255 / 0.55)` | `rgb(30 30 32 / 0.55)` |
| Thick | 30px | 190% | `rgb(249 249 249 / 0.78)` | `rgb(28 28 30 / 0.78)` |

Each material also has a composed `backdrop` (`blur() saturate()`), an inset top `highlight`, and a
`shadow` (appendix A.1). Canonical: `--material-<name>-blur|saturate|tint|highlight|shadow`.

Platform kit Liquid Glass: refraction 70, depth 30 (depth-medium 30), dispersion 20, splay 20
(splay-medium 20), light angle 0, opacity 25 (unit 0.25); frost regular 6px, medium 16px, large
16px; scroll-edge blur 10px; blend modes `plus-lighter` and `plus-darker`. Frost as blur is a
mapping. Shadows are per component (for example alert `0 8px 48px #00000040`, segmented selection
`0 2px 20px #0000000f`, glass button edge shadow); canonical shadow roles are `--shadow-raised`,
`--shadow-float`, `--shadow-focus`, `--shadow-focus-ring`.

## 8. Motion

| Preset | Duration | Curve | Canonical |
|---|---|---|---|
| Spring | 550ms | `cubic-bezier(0.32, 0.72, 0, 1)` | `--motion-spring-duration`, `--motion-spring-curve` |
| Spring bouncy | 700ms | `cubic-bezier(0.34, 1.3, 0.32, 1)` | `--motion-spring-bouncy-*` |
| Spring stiff | 380ms | `cubic-bezier(0.36, 0.9, 0.24, 1)` | `--motion-spring-stiff-*` |
| Fade | 250ms | `cubic-bezier(0.25, 0.1, 0.25, 1)` | `--motion-fade-*` |

Source: `@basenative/ios` (estimate). The platform kits define no motion.

## 9. Touch targets and control sizes

- Minimum touch target 44×44 CSS px: `--size-target-min: 2.75rem`. WCAG 2.2 minimum 24×24px:
  `--size-target-floor`.
- iOS kit control heights: button large 50px, medium 34px, small 28px; pop-up/pull-down 44px;
  segmented 50px (small 32px); field 34px; stepper 32px; alert action 48px; list row 52px; bars 49px;
  share close 44px; date chip 34px; date day 38px; switch 51×31px.
- macOS control sizes come from `control-*` tokens per `data-bn-control` (appendix A.6).

## 10. Breakpoints and fold

Breakpoints: watch 100, phone 390, duo-cover 446, tablet 768, duo-inner 939, desktop 1024, wide
1600px. Fold: 2 segments; segment width/height and second-segment left as `env(viewport-segment-*)`
with single-pane fallbacks; crease-safe margin 1rem. See
[`ios-posture.md` §12](ios-posture.md#12-foldables--the-duo-posture-standard).

## 11. Domain accent overrides

BaseNative keeps the iOS structure and replaces Apple blue with each domain's brand colour. Each
domain has one brand source (`brand.primary` in `apps/<domain>/www/content.json`, or
`apps/greenput/content.json`), and `deriveTheme()` in `libs/basenative/src/brand.js` derives the
tint roles for light and dark. Values on `main` at the time of writing:

| Domain | `brand.primary` | Note |
|---|---|---|
| basenative | `#f5c518` | Light fill 1.57:1 → mandatory 1px ring `#b28d00` (3.03/3.13:1) |
| boxsized | `#c19a6b` | |
| duganlabs | `#3730a3` | Dark tint `#7981fa` |
| greenput | `#0b6b45` | Secondary `#6ee7b7` |
| hipowerinc | `#ffe600` | Light fill → 1px ring `#a39300` |
| pendingbusiness | `#475569` | Derived dark accent `#808fa5` (ADR 0011 default) |
| t4bs | `#c4168a` | Dark tint `#ed49ae`; neutral surface default |
| theduganhouse | `#7d9a7e` | |
| visitnorthwood | `#1e5b3f` | |
| warrendugan | `#c8102e` | Dark tint `#f84d55`; chapter hues dropped (ADR 0011 default) |
| warrenmd | `#1c5d8c` | |

The BaseNative sheet's own default tint is `#e8920a`; per-site accents override `--color-tint` and
its sibling roles at runtime. Always read the live `content.json`; this table is a snapshot.

## 12. Contrast, hue, and ring rules

- **WCAG 2.2 AA:** text ≥ 4.5:1 (large text ≥ 3:1); non-text UI and focus indicators ≥ 3:1. Check
  translucent labels after compositing over their surface.
- **OKLCH hue gate ±5°:** a derived brand colour (tint, strong, hover, pressed, dark variants) must
  stay within 5° of the brand hue in OKLCH, so derivation never shifts the brand identity
  (`HUE_GATE = 5`).
- **Fill floor 3:1 and 1px light-fill ring:** a filled primary needs 3:1 against the page. When the
  light-mode fill is under 3:1 and darkening it would change the brand, the fill stays and a 1px ring
  of ≥ 3:1 is drawn (`--color-tint-ring`): basenative `#b28d00`, hipowerinc `#a39300`. A valid
  `brand.ring` overrides the computed ring (PR #446). Disabled ringed buttons keep the ring at full
  opacity (PR #433).
- **Increased contrast:** derived per
  [`components-and-behaviors.md` §7](components-and-behaviors.md#7-increased-contrast-derivation).

## 13. Canonical token mapping

| Source name (iOS foundation) | Source name (platform kit) | Canonical BaseNative token |
|---|---|---|
| `color-bg` | `color-bg`, `color-backgrounds-primary` | `--color-background` |
| `color-bg-secondary` | `color-backgrounds-secondary` | `--color-background-2` |
| `color-bg-tertiary` | `color-backgrounds-tertiary` | `--color-background-3` |
| `color-bg-grouped` | `color-backgrounds-grouped-primary` | `--color-background-grouped` |
| `color-bg-grouped-secondary` | `color-backgrounds-grouped-secondary` | `--color-background-grouped-2` |
| `color-bg-grouped-tertiary` | `color-backgrounds-grouped-tertiary` | `--color-background-grouped-3` |
| `color-label` | `color-labels-primary` | `--color-text-label` |
| `color-label-secondary` | `color-labels-secondary` | `--color-text-label-2` |
| `color-label-tertiary` | `color-labels-tertiary` | `--color-text-label-3` |
| `color-label-quaternary` | `color-labels-quaternary` | `--color-text-label-4` |
| `color-placeholder` | — | `--color-text-label-placeholder` |
| `color-fill` … `color-fill-quaternary` | `color-fills-primary` … `color-fills-quaternary` | `--color-fill` … `--color-fill-4` |
| `color-separator` | `color-separators-non-opaque` | `--color-border-separator` |
| `color-separator-opaque` | `color-separators-opaque` | `--color-border-separator-opaque` |
| `color-link`, `color-blue` | `color-accents-blue`, `color-accent` | `--color-tint` (brand-derived) |
| — | `color-overlays-default` | `--color-scrim` |
| `color-red` / `color-green` / `color-orange` | `color-accents-red` / `-green` / `-orange` | status roles `--color-danger*` / `--color-success*` / `--color-warning*` |
| `color-<system>` | `color-accents-<name>` | `--palette-system-<name>` |
| `font-family`, `font-family-display` | `font-family` | `--font-family-text`, `--font-family-display` |
| `font-<style>-size/leading/weight/tracking` | `font-<style>-size/leading/...` | `--font-<style>-size/leading/weight/tracking` |
| — | `weight-<name>` | `--font-weight-<name>` |
| `space-1` … `space-8` | — | `--spacing-1` … `--spacing-8` |
| `margin`, `margin-wide` | `margin` | `--spacing-margin`, `--spacing-margin-wide` |
| `safe-*` | — | `--spacing-safe-*` |
| `hairline` | — | `--size-hairline` |
| `radius-<step>` | kit control radii | `--size-radius-<step>` |
| `glass-<material>-<channel>` | `glass-*`, `material-*` (macOS) | `--material-<material>-<channel>` |
| `motion-<preset>-duration/timing` | — | `--motion-<preset>-duration/curve` |

Rules: do not add `--bn-*` aliases; read roles, not palette steps; brand accents override tint
roles only.

## 14. `tokens.json` structure

```jsonc
{
  "provenance": { "sources": [ ... ], "note": "..." },
  "rules": { "wcag": {...}, "hueGateDeg": 5, "lightFillRing": "...", "targetMinPx": 44, "targetFloorPx": 24 },
  "ios": {
    "contexts": [ { "scheme": "light|dark", "selector": "...", "media": "...", "tokens": { "--bn-ios-...": "..." } } ],
    "data": { "PROVENANCE": {...}, "SYSTEM_COLORS": {...}, "TYPE_STYLES": {...}, "GLASS_MATERIALS": {...}, "RADII": {...}, "SPACING": {...}, "LAYOUT": {...}, "BREAKPOINTS": {...}, "FOLD": {...}, "MOTION": {...}, ... }
  },
  "platform": {
    "contexts": [ { "platform": "ios|macos", "scheme": "...", "contrast": "...", "axes": ["type=ax1"], "selector": "...", "media": "...", "tokens": { "--bn-plat-...": "..." } } ],
    "kitExtract": { "meta": {...}, "ios": {...}, "macos": {...}, "missing": {...} },
    "provenance": { "color": "kit", ..., "increasedContrast": "derived" }
  }
}
```

The kit extract keeps the original Figma extraction: colour values in `#RRGGBBAA` plus `*_css`
rgb/rgba forms, colour styles, text styles, dimensions, Liquid Glass, scroll edge, macOS materials
and control sizes, and the `missing` list (increased-contrast colours not in the kits, unread
materials pages, no shadow or grid styles).

## Appendix A — every token declaration

### A.1 iOS foundation (`@basenative/ios` 2.3.2) — complete sheet

Every declaration in `ios/src/tokens.css` (268 across 3 blocks: light `:root`, dark via `prefers-color-scheme: dark` on `:root:not([data-theme="light"])`, and `[data-theme="dark"]`). Colours change per scheme; everything else is scheme-independent.

| Source token | Light | Dark |
|---|---|---|
| `font-family` | `-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', system-ui, sans-serif` | — |
| `font-family-display` | `-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', system-ui, sans-serif` | — |
| `font-large-title-size` | `2.125rem` | — |
| `font-large-title-leading` | `1.2059` | — |
| `font-large-title-weight` | `400` | — |
| `font-large-title-tracking` | `-0.015em` | — |
| `font-large-title` | `400 2.125rem/1.2059 var(--bn-ios-font-family-display)` | — |
| `font-title-1-size` | `1.75rem` | — |
| `font-title-1-leading` | `1.2143` | — |
| `font-title-1-weight` | `400` | — |
| `font-title-1-tracking` | `-0.012em` | — |
| `font-title-1` | `400 1.75rem/1.2143 var(--bn-ios-font-family-display)` | — |
| `font-title-2-size` | `1.375rem` | — |
| `font-title-2-leading` | `1.2727` | — |
| `font-title-2-weight` | `400` | — |
| `font-title-2-tracking` | `-0.008em` | — |
| `font-title-2` | `400 1.375rem/1.2727 var(--bn-ios-font-family-display)` | — |
| `font-title-3-size` | `1.25rem` | — |
| `font-title-3-leading` | `1.25` | — |
| `font-title-3-weight` | `400` | — |
| `font-title-3-tracking` | `-0.006em` | — |
| `font-title-3` | `400 1.25rem/1.25 var(--bn-ios-font-family-display)` | — |
| `font-headline-size` | `1.0625rem` | — |
| `font-headline-leading` | `1.2941` | — |
| `font-headline-weight` | `600` | — |
| `font-headline-tracking` | `-0.002em` | — |
| `font-headline` | `600 1.0625rem/1.2941 var(--bn-ios-font-family)` | — |
| `font-body-size` | `1.0625rem` | — |
| `font-body-leading` | `1.2941` | — |
| `font-body-weight` | `400` | — |
| `font-body-tracking` | `-0.002em` | — |
| `font-body` | `400 1.0625rem/1.2941 var(--bn-ios-font-family)` | — |
| `font-callout-size` | `1rem` | — |
| `font-callout-leading` | `1.3125` | — |
| `font-callout-weight` | `400` | — |
| `font-callout-tracking` | `-0.001em` | — |
| `font-callout` | `400 1rem/1.3125 var(--bn-ios-font-family)` | — |
| `font-subheadline-size` | `0.9375rem` | — |
| `font-subheadline-leading` | `1.3333` | — |
| `font-subheadline-weight` | `400` | — |
| `font-subheadline-tracking` | `0em` | — |
| `font-subheadline` | `400 0.9375rem/1.3333 var(--bn-ios-font-family)` | — |
| `font-footnote-size` | `0.8125rem` | — |
| `font-footnote-leading` | `1.3846` | — |
| `font-footnote-weight` | `400` | — |
| `font-footnote-tracking` | `0.004em` | — |
| `font-footnote` | `400 0.8125rem/1.3846 var(--bn-ios-font-family)` | — |
| `font-caption-1-size` | `0.75rem` | — |
| `font-caption-1-leading` | `1.3333` | — |
| `font-caption-1-weight` | `400` | — |
| `font-caption-1-tracking` | `0.008em` | — |
| `font-caption-1` | `400 0.75rem/1.3333 var(--bn-ios-font-family)` | — |
| `font-caption-2-size` | `0.6875rem` | — |
| `font-caption-2-leading` | `1.1818` | — |
| `font-caption-2-weight` | `400` | — |
| `font-caption-2-tracking` | `0.011em` | — |
| `font-caption-2` | `400 0.6875rem/1.1818 var(--bn-ios-font-family)` | — |
| `radius-none` | `0` | — |
| `radius-xs` | `0.25rem` | — |
| `radius-sm` | `0.5rem` | — |
| `radius-md` | `0.625rem` | — |
| `radius-lg` | `0.75rem` | — |
| `radius-xl` | `1rem` | — |
| `radius-2xl` | `1.25rem` | — |
| `radius-3xl` | `1.5rem` | — |
| `radius-4xl` | `1.75rem` | — |
| `radius-pill` | `9999px` | — |
| `space-1` | `0.25rem` | — |
| `space-2` | `0.5rem` | — |
| `space-3` | `0.75rem` | — |
| `space-4` | `1rem` | — |
| `space-5` | `1.25rem` | — |
| `space-6` | `1.5rem` | — |
| `space-7` | `2rem` | — |
| `space-8` | `2.5rem` | — |
| `safe-top` | `env(safe-area-inset-top, 0px)` | — |
| `safe-right` | `env(safe-area-inset-right, 0px)` | — |
| `safe-bottom` | `env(safe-area-inset-bottom, 0px)` | — |
| `safe-left` | `env(safe-area-inset-left, 0px)` | — |
| `margin` | `1rem` | — |
| `margin-wide` | `1.25rem` | — |
| `hairline` | `0.5px` | — |
| `breakpoint-watch` | `100px` | — |
| `breakpoint-phone` | `390px` | — |
| `breakpoint-duo-cover` | `446px` | — |
| `breakpoint-tablet` | `768px` | — |
| `breakpoint-duo-inner` | `939px` | — |
| `breakpoint-desktop` | `1024px` | — |
| `breakpoint-wide` | `1600px` | — |
| `fold-segments` | `2` | — |
| `fold-segment-width` | `env(viewport-segment-width 0 0, 100vw)` | — |
| `fold-segment-height` | `env(viewport-segment-height 0 0, 100vh)` | — |
| `fold-second-segment-left` | `env(viewport-segment-left 1 0, 100vw)` | — |
| `fold-crease-safe-margin` | `1rem` | — |
| `motion-spring-duration` | `550ms` | — |
| `motion-spring-timing` | `cubic-bezier(0.32, 0.72, 0, 1)` | — |
| `motion-spring` | `550ms cubic-bezier(0.32, 0.72, 0, 1)` | — |
| `motion-spring-bouncy-duration` | `700ms` | — |
| `motion-spring-bouncy-timing` | `cubic-bezier(0.34, 1.3, 0.32, 1)` | — |
| `motion-spring-bouncy` | `700ms cubic-bezier(0.34, 1.3, 0.32, 1)` | — |
| `motion-spring-stiff-duration` | `380ms` | — |
| `motion-spring-stiff-timing` | `cubic-bezier(0.36, 0.9, 0.24, 1)` | — |
| `motion-spring-stiff` | `380ms cubic-bezier(0.36, 0.9, 0.24, 1)` | — |
| `motion-fade-duration` | `250ms` | — |
| `motion-fade-timing` | `cubic-bezier(0.25, 0.1, 0.25, 1)` | — |
| `motion-fade` | `250ms cubic-bezier(0.25, 0.1, 0.25, 1)` | — |
| `glass-ultra-thin-blur` | `8px` | — |
| `glass-ultra-thin-saturate` | `160%` | — |
| `glass-ultra-thin-backdrop` | `blur(8px) saturate(160%)` | — |
| `glass-thin-blur` | `12px` | — |
| `glass-thin-saturate` | `170%` | — |
| `glass-thin-backdrop` | `blur(12px) saturate(170%)` | — |
| `glass-regular-blur` | `20px` | — |
| `glass-regular-saturate` | `180%` | — |
| `glass-regular-backdrop` | `blur(20px) saturate(180%)` | — |
| `glass-thick-blur` | `30px` | — |
| `glass-thick-saturate` | `190%` | — |
| `glass-thick-backdrop` | `blur(30px) saturate(190%)` | — |
| `color-blue` | `#007aff` | `#0a84ff` |
| `color-green` | `#34c759` | `#30d158` |
| `color-indigo` | `#5856d6` | `#5e5ce6` |
| `color-orange` | `#ff9500` | `#ff9f0a` |
| `color-pink` | `#ff2d55` | `#ff375f` |
| `color-purple` | `#af52de` | `#bf5af2` |
| `color-red` | `#ff3b30` | `#ff453a` |
| `color-teal` | `#5ac8fa` | `#64d2ff` |
| `color-yellow` | `#ffcc00` | `#ffd60a` |
| `color-mint` | `#00c7be` | `#66d4cf` |
| `color-cyan` | `#32ade6` | `#64d2ff` |
| `color-brown` | `#a2845e` | `#ac8e68` |
| `color-gray` | `#8e8e93` | `#8e8e93` |
| `color-gray-2` | `#aeaeb2` | `#636366` |
| `color-gray-3` | `#c7c7cc` | `#48484a` |
| `color-gray-4` | `#d1d1d6` | `#3a3a3c` |
| `color-gray-5` | `#e5e5ea` | `#2c2c2e` |
| `color-gray-6` | `#f2f2f7` | `#1c1c1e` |
| `color-label` | `#000000` | `#ffffff` |
| `color-label-secondary` | `rgb(60 60 67 / 0.6)` | `rgb(235 235 245 / 0.6)` |
| `color-label-tertiary` | `rgb(60 60 67 / 0.3)` | `rgb(235 235 245 / 0.3)` |
| `color-label-quaternary` | `rgb(60 60 67 / 0.18)` | `rgb(235 235 245 / 0.16)` |
| `color-placeholder` | `rgb(60 60 67 / 0.3)` | `rgb(235 235 245 / 0.3)` |
| `color-bg` | `#ffffff` | `#000000` |
| `color-bg-secondary` | `#f2f2f7` | `#1c1c1e` |
| `color-bg-tertiary` | `#ffffff` | `#2c2c2e` |
| `color-bg-grouped` | `#f2f2f7` | `#000000` |
| `color-bg-grouped-secondary` | `#ffffff` | `#1c1c1e` |
| `color-bg-grouped-tertiary` | `#f2f2f7` | `#2c2c2e` |
| `color-fill` | `rgb(120 120 128 / 0.2)` | `rgb(120 120 128 / 0.36)` |
| `color-fill-secondary` | `rgb(120 120 128 / 0.16)` | `rgb(120 120 128 / 0.32)` |
| `color-fill-tertiary` | `rgb(118 118 128 / 0.12)` | `rgb(118 118 128 / 0.24)` |
| `color-fill-quaternary` | `rgb(116 116 128 / 0.08)` | `rgb(118 118 128 / 0.18)` |
| `color-separator` | `rgb(60 60 67 / 0.29)` | `rgb(84 84 88 / 0.6)` |
| `color-separator-opaque` | `#c6c6c8` | `#38383a` |
| `color-link` | `#007aff` | `#0a84ff` |
| `glass-ultra-thin-tint` | `rgb(255 255 255 / 0.35)` | `rgb(28 28 30 / 0.35)` |
| `glass-ultra-thin-highlight` | `inset 0 1px 0 rgb(255 255 255 / 0.4)` | `inset 0 1px 0 rgb(255 255 255 / 0.12)` |
| `glass-ultra-thin-shadow` | `0 8px 24px rgb(0 0 0 / 0.08)` | `0 8px 24px rgb(0 0 0 / 0.35)` |
| `glass-thin-tint` | `rgb(255 255 255 / 0.45)` | `rgb(28 28 30 / 0.45)` |
| `glass-thin-highlight` | `inset 0 1px 0 rgb(255 255 255 / 0.45)` | `inset 0 1px 0 rgb(255 255 255 / 0.15)` |
| `glass-thin-shadow` | `0 10px 28px rgb(0 0 0 / 0.1)` | `0 10px 28px rgb(0 0 0 / 0.4)` |
| `glass-regular-tint` | `rgb(255 255 255 / 0.55)` | `rgb(30 30 32 / 0.55)` |
| `glass-regular-highlight` | `inset 0 1px 0 rgb(255 255 255 / 0.5)` | `inset 0 1px 0 rgb(255 255 255 / 0.18)` |
| `glass-regular-shadow` | `0 12px 32px rgb(0 0 0 / 0.12)` | `0 12px 32px rgb(0 0 0 / 0.45)` |
| `glass-thick-tint` | `rgb(249 249 249 / 0.78)` | `rgb(28 28 30 / 0.78)` |
| `glass-thick-highlight` | `inset 0 1px 0 rgb(255 255 255 / 0.55)` | `inset 0 1px 0 rgb(255 255 255 / 0.22)` |
| `glass-thick-shadow` | `0 16px 40px rgb(0 0 0 / 0.16)` | `0 16px 40px rgb(0 0 0 / 0.5)` |
| `scroll-edge` | `1.25rem` | `1.25rem` |
| `scroll-edge-fade` | `linear-gradient(to bottom, var(--bn-ios-color-bg), transparent)` | `linear-gradient(to bottom, var(--bn-ios-color-bg), transparent)` |

### A.2 Platform kit (`@basenative/platform` 2.1.0) — base contexts

Source: `platform/src/tokens.css` (2,962 declarations across 62 blocks). The tables below give the eight base contexts; device, Dynamic Type, leading, and control-size override blocks follow in A.3–A.6. Columns: iOS light, iOS dark, iOS light increased contrast, iOS dark increased contrast, macOS light, macOS dark, macOS light increased contrast, macOS dark increased contrast. A blank (`—`) means the token is not declared in that context and inherits.

#### A.2.1 Colour — iOS kit (135 tokens)

| Source token | iOS L | iOS D | iOS L+ | iOS D+ | mac L | mac D | mac L+ | mac D+ |
|---|---|---|---|---|---|---|---|---|
| `color-accents-blue` | `rgb(0, 136, 255)` | `rgb(0, 145, 255)` | `rgb(0, 114, 214)` | `rgb(41, 163, 255)` | `rgb(0, 136, 255)` | `rgb(0, 145, 255)` | `rgb(0, 114, 214)` | `rgb(41, 163, 255)` |
| `color-accents-brown` | `rgb(172, 127, 94)` | `rgb(183, 138, 102)` | `rgb(149, 107, 77)` | `rgb(196, 159, 130)` | `rgb(172, 127, 94)` | `rgb(183, 138, 102)` | `rgb(149, 107, 77)` | `rgb(196, 159, 130)` |
| `color-accents-cyan` | `rgb(0, 192, 232)` | `rgb(60, 211, 254)` | `rgb(0, 124, 150)` | `rgb(101, 220, 254)` | `rgb(0, 192, 232)` | `rgb(60, 211, 254)` | `rgb(0, 124, 150)` | `rgb(101, 220, 254)` |
| `color-accents-green` | `rgb(52, 199, 89)` | `rgb(48, 209, 88)` | `rgb(35, 134, 60)` | `rgb(81, 216, 115)` | `rgb(52, 199, 89)` | `rgb(48, 209, 88)` | `rgb(35, 134, 60)` | `rgb(81, 216, 115)` |
| `color-accents-indigo` | `rgb(97, 85, 245)` | `rgb(109, 124, 255)` | `rgb(61, 46, 243)` | `rgb(150, 161, 255)` | `rgb(97, 85, 245)` | `rgb(109, 124, 255)` | `rgb(61, 46, 243)` | `rgb(150, 161, 255)` |
| `color-accents-mint` | `rgb(0, 200, 179)` | `rgb(0, 218, 195)` | `rgb(0, 129, 115)` | `rgb(4, 255, 228)` | `rgb(0, 200, 179)` | `rgb(0, 218, 195)` | `rgb(0, 129, 115)` | `rgb(4, 255, 228)` |
| `color-accents-orange` | `rgb(255, 141, 40)` | `rgb(255, 146, 48)` | `rgb(183, 86, 0)` | `rgb(255, 167, 89)` | `rgb(255, 141, 40)` | `rgb(255, 146, 48)` | `rgb(183, 86, 0)` | `rgb(255, 167, 89)` |
| `color-accents-pink` | `rgb(255, 45, 85)` | `rgb(255, 55, 95)` | `rgb(229, 0, 44)` | `rgb(255, 96, 128)` | `rgb(255, 45, 85)` | `rgb(255, 55, 95)` | `rgb(229, 0, 44)` | `rgb(255, 96, 128)` |
| `color-accents-purple` | `rgb(203, 48, 224)` | `rgb(219, 52, 242)` | `rgb(197, 33, 219)` | `rgb(226, 90, 244)` | `rgb(203, 48, 224)` | `rgb(219, 52, 242)` | `rgb(197, 33, 219)` | `rgb(226, 90, 244)` |
| `color-accents-red` | `rgb(255, 56, 60)` | `rgb(255, 66, 69)` | `rgb(229, 0, 5)` | `rgb(255, 107, 109)` | `rgb(255, 56, 60)` | `rgb(255, 66, 69)` | `rgb(229, 0, 5)` | `rgb(255, 107, 109)` |
| `color-accents-teal` | `rgb(0, 195, 208)` | `rgb(0, 210, 224)` | `rgb(0, 128, 137)` | `rgb(10, 240, 255)` | `rgb(0, 195, 208)` | `rgb(0, 210, 224)` | `rgb(0, 128, 137)` | `rgb(10, 240, 255)` |
| `color-accents-yellow` | `rgb(255, 204, 0)` | `rgb(255, 214, 0)` | `rgb(143, 114, 0)` | `rgb(255, 221, 41)` | `rgb(255, 204, 0)` | `rgb(255, 214, 0)` | `rgb(143, 114, 0)` | `rgb(255, 221, 41)` |
| `color-backgrounds-grouped-primary` | `rgb(242, 242, 247)` | `rgb(0, 0, 0)` | `rgb(242, 242, 247)` | `rgb(0, 0, 0)` | — | — | — | — |
| `color-backgrounds-grouped-primary-elevated` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | — | — | — | — |
| `color-backgrounds-grouped-secondary` | `rgb(255, 255, 255)` | `rgb(28, 28, 30)` | `rgb(255, 255, 255)` | `rgb(28, 28, 30)` | — | — | — | — |
| `color-backgrounds-grouped-secondary-elevated` | `rgb(255, 255, 255)` | `rgb(44, 44, 46)` | `rgb(255, 255, 255)` | `rgb(44, 44, 46)` | — | — | — | — |
| `color-backgrounds-grouped-tertiary` | `rgb(242, 242, 247)` | `rgb(44, 44, 46)` | `rgb(242, 242, 247)` | `rgb(44, 44, 46)` | — | — | — | — |
| `color-backgrounds-grouped-tertiary-elevated` | `rgb(242, 242, 247)` | `rgb(58, 58, 60)` | `rgb(242, 242, 247)` | `rgb(58, 58, 60)` | — | — | — | — |
| `color-backgrounds-primary` | `rgb(255, 255, 255)` | `rgb(0, 0, 0)` | `rgb(255, 255, 255)` | `rgb(0, 0, 0)` | — | — | — | — |
| `color-backgrounds-primary-elevated` | `rgb(255, 255, 255)` | `rgb(28, 28, 30)` | `rgb(255, 255, 255)` | `rgb(28, 28, 30)` | — | — | — | — |
| `color-backgrounds-secondary` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | — | — | — | — |
| `color-backgrounds-secondary-elevated` | `rgb(242, 242, 247)` | `rgb(44, 44, 46)` | `rgb(242, 242, 247)` | `rgb(44, 44, 46)` | — | — | — | — |
| `color-backgrounds-tertiary` | `rgb(255, 255, 255)` | `rgb(44, 44, 46)` | `rgb(255, 255, 255)` | `rgb(44, 44, 46)` | — | — | — | — |
| `color-backgrounds-tertiary-elevated` | `rgb(255, 255, 255)` | `rgb(58, 58, 60)` | `rgb(255, 255, 255)` | `rgb(58, 58, 60)` | — | — | — | — |
| `color-fills-primary` | `rgba(120, 120, 120, 0.2)` | `rgba(120, 120, 128, 0.361)` | `rgba(120, 120, 120, 0.32)` | `rgba(120, 120, 128, 0.578)` | — | — | — | — |
| `color-fills-quaternary` | `rgba(116, 116, 128, 0.078)` | `rgba(118, 118, 128, 0.18)` | `rgba(116, 116, 128, 0.182)` | `rgba(118, 118, 128, 0.288)` | — | — | — | — |
| `color-fills-secondary` | `rgba(120, 120, 128, 0.161)` | `rgba(120, 120, 128, 0.322)` | `rgba(120, 120, 128, 0.258)` | `rgba(120, 120, 128, 0.515)` | — | — | — | — |
| `color-fills-tertiary` | `rgba(118, 118, 128, 0.122)` | `rgba(118, 118, 128, 0.239)` | `rgba(118, 118, 128, 0.195)` | `rgba(118, 118, 128, 0.382)` | — | — | — | — |
| `color-fills-vibrant-primary` | `rgb(204, 204, 204)` | `rgb(51, 51, 51)` | `rgb(117, 117, 117)` | `rgb(117, 117, 117)` | — | — | — | — |
| `color-fills-vibrant-secondary` | `rgb(224, 224, 224)` | `rgb(31, 31, 31)` | `rgb(117, 117, 117)` | `rgb(118, 118, 118)` | — | — | — | — |
| `color-fills-vibrant-tertiary` | `rgb(237, 237, 237)` | `rgb(18, 18, 18)` | `rgb(115, 115, 115)` | `rgb(120, 120, 120)` | — | — | — | — |
| `color-grays-black` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` | `rgb(0, 0, 0)` |
| `color-grays-gray` | `rgb(142, 142, 147)` | `rgb(142, 142, 147)` | `rgb(116, 116, 122)` | `rgb(163, 163, 167)` | `rgb(142, 142, 147)` | `rgb(152, 152, 159)` | `rgb(116, 116, 122)` | `rgb(173, 173, 179)` |
| `color-grays-gray-2` | `rgb(174, 174, 178)` | `rgb(99, 99, 102)` | `rgb(174, 174, 178)` | `rgb(99, 99, 102)` | — | — | — | — |
| `color-grays-gray-3` | `rgb(199, 199, 204)` | `rgb(72, 72, 74)` | `rgb(199, 199, 204)` | `rgb(72, 72, 74)` | — | — | — | — |
| `color-grays-gray-4` | `rgb(209, 209, 214)` | `rgb(58, 58, 60)` | `rgb(209, 209, 214)` | `rgb(58, 58, 60)` | — | — | — | — |
| `color-grays-gray-5` | `rgb(229, 229, 234)` | `rgb(44, 44, 46)` | `rgb(229, 229, 234)` | `rgb(44, 44, 46)` | — | — | — | — |
| `color-grays-gray-6` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | `rgb(242, 242, 247)` | `rgb(28, 28, 30)` | — | — | — | — |
| `color-grays-white` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` |
| `color-labels-primary` | `rgb(0, 0, 0)` | `rgb(255, 255, 255)` | `rgb(0, 0, 0)` | `rgb(255, 255, 255)` | `rgba(0, 0, 0, 0.851)` | `rgba(255, 255, 255, 0.851)` | `rgba(0, 0, 0, 0.971)` | `rgba(255, 255, 255, 0.971)` |
| `color-labels-quaternary` | `rgba(60, 60, 67, 0.18)` | `rgba(235, 235, 245, 0.161)` | `rgba(60, 60, 67, 0.546)` | `rgba(235, 235, 245, 0.378)` | `rgba(0, 0, 0, 0.102)` | `rgba(255, 255, 255, 0.102)` | `rgba(0, 0, 0, 0.417)` | `rgba(255, 255, 255, 0.33)` |
| `color-labels-secondary` | `rgba(60, 60, 67, 0.6)` | `rgba(235, 235, 245, 0.698)` | `rgba(60, 60, 67, 0.854)` | `rgba(235, 235, 245, 0.818)` | `rgba(0, 0, 0, 0.502)` | `rgba(255, 255, 255, 0.549)` | `rgba(0, 0, 0, 0.651)` | `rgba(255, 255, 255, 0.613)` |
| `color-labels-tertiary` | `rgba(60, 60, 67, 0.302)` | `rgba(235, 235, 245, 0.302)` | `rgba(60, 60, 67, 0.702)` | `rgba(235, 235, 245, 0.493)` | `rgba(0, 0, 0, 0.251)` | `rgba(255, 255, 255, 0.251)` | `rgba(0, 0, 0, 0.535)` | `rgba(255, 255, 255, 0.457)` |
| `color-labels-vibrant-controls-primary` | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` | — | — | — | — |
| `color-labels-vibrant-controls-secondary` | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` | — | — | — | — |
| `color-labels-vibrant-controls-tertiary` | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` | — | — | — | — |
| `color-labels-vibrant-primary` | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` | — | — | — | — |
| `color-labels-vibrant-quaternary` | `rgb(217, 217, 217)` | `rgb(38, 38, 38)` | `rgb(217, 217, 217)` | `rgb(38, 38, 38)` | — | — | — | — |
| `color-labels-vibrant-secondary` | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` | — | — | — | — |
| `color-labels-vibrant-tertiary` | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` | — | — | — | — |
| `color-miscellaneous-buttons-bg-destructive` | `rgba(255, 56, 60, 0.141)` | `rgba(255, 66, 69, 0.141)` | `rgba(255, 56, 60, 0.226)` | `rgba(255, 66, 69, 0.226)` | — | — | — | — |
| `color-miscellaneous-keyboards-emoji-mic` | `rgb(0, 0, 0)` | `rgb(255, 255, 255)` | `rgb(0, 0, 0)` | `rgb(255, 255, 255)` | — | — | — | — |
| `color-miscellaneous-segmented-control-selected-fill` | `rgb(255, 255, 255)` | `rgba(255, 255, 255, 0.271)` | `rgb(117, 117, 117)` | `rgba(255, 255, 255, 0.434)` | — | — | — | — |
| `color-miscellaneous-sidebar-sidebar-bg-active` | `rgb(218, 230, 242)` | `rgb(20, 21, 23)` | `rgb(218, 230, 242)` | `rgb(20, 21, 23)` | — | — | — | — |
| `color-miscellaneous-sidebar-sidebar-bg-inactive` | `rgb(237, 244, 250)` | `rgb(19, 20, 20)` | `rgb(237, 244, 250)` | `rgb(19, 20, 20)` | — | — | — | — |
| `color-miscellaneous-tab-bar-selection` | `rgb(0, 136, 255)` | `rgb(255, 255, 255)` | `rgb(0, 114, 214)` | `rgb(255, 255, 255)` | — | — | — | — |
| `color-miscellaneous-toggle-ax-label-off` | `rgb(179, 179, 179)` | `rgb(166, 166, 166)` | `rgb(179, 179, 179)` | `rgb(166, 166, 166)` | — | — | — | — |
| `color-overlays-activity-view-controller` | `rgba(0, 0, 0, 0.2)` | `rgba(0, 0, 0, 0.29)` | `rgba(0, 0, 0, 0.25)` | `rgba(0, 0, 0, 0.363)` | — | — | — | — |
| `color-overlays-default` | `rgba(0, 0, 0, 0.2)` | `rgba(0, 0, 0, 0.478)` | `rgba(0, 0, 0, 0.25)` | `rgba(0, 0, 0, 0.597)` | — | — | — | — |
| `color-separators-non-opaque` | `rgba(0, 0, 0, 0.122)` | `rgba(255, 255, 255, 0.169)` | `rgb(198, 198, 200)` | `rgb(56, 56, 58)` | — | — | — | — |
| `color-separators-opaque` | `rgb(198, 198, 200)` | `rgb(56, 56, 58)` | `rgb(198, 198, 200)` | `rgb(56, 56, 58)` | — | — | — | — |
| `color-separators-vibrant` | `rgb(230, 230, 230)` | `rgb(26, 26, 26)` | `rgb(198, 198, 200)` | `rgb(56, 56, 58)` | — | — | — | — |
| `color-label` | `var(--bn-plat-color-labels-primary)` | `var(--bn-plat-color-labels-primary)` | — | — | `var(--bn-plat-color-labels-primary)` | `var(--bn-plat-color-labels-primary)` | — | — |
| `color-label-secondary` | `var(--bn-plat-color-labels-secondary)` | `var(--bn-plat-color-labels-secondary)` | — | — | `var(--bn-plat-color-labels-secondary)` | `var(--bn-plat-color-labels-secondary)` | — | — |
| `color-label-tertiary` | `var(--bn-plat-color-labels-tertiary)` | `var(--bn-plat-color-labels-tertiary)` | — | — | `var(--bn-plat-color-labels-tertiary)` | `var(--bn-plat-color-labels-tertiary)` | — | — |
| `color-label-quaternary` | `var(--bn-plat-color-labels-quaternary)` | `var(--bn-plat-color-labels-quaternary)` | — | — | `var(--bn-plat-color-labels-quaternary)` | `var(--bn-plat-color-labels-quaternary)` | — | — |
| `color-fill` | `var(--bn-plat-color-fills-primary)` | `var(--bn-plat-color-fills-primary)` | — | — | `var(--bn-plat-color-fills-opaque-primary)` | `var(--bn-plat-color-fills-opaque-primary)` | — | — |
| `color-fill-secondary` | `var(--bn-plat-color-fills-secondary)` | `var(--bn-plat-color-fills-secondary)` | — | — | — | — | — | — |
| `color-fill-tertiary` | `var(--bn-plat-color-fills-tertiary)` | `var(--bn-plat-color-fills-tertiary)` | — | — | — | — | — | — |
| `color-fill-quaternary` | `var(--bn-plat-color-fills-quaternary)` | `var(--bn-plat-color-fills-quaternary)` | — | — | — | — | — | — |
| `color-bg` | `var(--bn-plat-color-backgrounds-primary)` | `var(--bn-plat-color-backgrounds-primary)` | — | — | `var(--bn-plat-color-window-background)` | `var(--bn-plat-color-window-background)` | — | — |
| `color-bg-secondary` | `var(--bn-plat-color-backgrounds-secondary)` | `var(--bn-plat-color-backgrounds-secondary)` | — | — | — | — | — | — |
| `color-bg-tertiary` | `var(--bn-plat-color-backgrounds-tertiary)` | `var(--bn-plat-color-backgrounds-tertiary)` | — | — | — | — | — | — |
| `color-bg-grouped` | `var(--bn-plat-color-backgrounds-grouped-primary)` | `var(--bn-plat-color-backgrounds-grouped-primary)` | — | — | — | — | — | — |
| `color-separator` | `var(--bn-plat-color-separators-non-opaque)` | `var(--bn-plat-color-separators-non-opaque)` | — | — | `var(--bn-plat-color-miscellaneous-tables-column-separator)` | `var(--bn-plat-color-miscellaneous-tables-column-separator)` | — | — |
| `color-separator-opaque` | `var(--bn-plat-color-separators-opaque)` | `var(--bn-plat-color-separators-opaque)` | — | — | — | — | — | — |
| `color-overlay` | `var(--bn-plat-color-overlays-default)` | `var(--bn-plat-color-overlays-default)` | — | — | `var(--bn-plat-color-miscellaneous-alerts-overlay)` | `var(--bn-plat-color-miscellaneous-alerts-overlay)` | — | — |
| `color-accent` | `var(--bn-plat-color-accents-blue)` | `var(--bn-plat-color-accents-blue)` | — | — | `var(--bn-plat-color-accents-blue)` | `var(--bn-plat-color-accents-blue)` | — | — |
| `color-gray` | `var(--bn-plat-color-grays-gray)` | `var(--bn-plat-color-grays-gray)` | — | — | `var(--bn-plat-color-grays-gray)` | `var(--bn-plat-color-grays-gray)` | — | — |
| `color-accent-red` | `var(--bn-plat-color-accents-red)` | `var(--bn-plat-color-accents-red)` | — | — | `var(--bn-plat-color-accents-red)` | `var(--bn-plat-color-accents-red)` | — | — |
| `color-accent-orange` | `var(--bn-plat-color-accents-orange)` | `var(--bn-plat-color-accents-orange)` | — | — | `var(--bn-plat-color-accents-orange)` | `var(--bn-plat-color-accents-orange)` | — | — |
| `color-accent-yellow` | `var(--bn-plat-color-accents-yellow)` | `var(--bn-plat-color-accents-yellow)` | — | — | `var(--bn-plat-color-accents-yellow)` | `var(--bn-plat-color-accents-yellow)` | — | — |
| `color-accent-green` | `var(--bn-plat-color-accents-green)` | `var(--bn-plat-color-accents-green)` | — | — | `var(--bn-plat-color-accents-green)` | `var(--bn-plat-color-accents-green)` | — | — |
| `color-accent-mint` | `var(--bn-plat-color-accents-mint)` | `var(--bn-plat-color-accents-mint)` | — | — | `var(--bn-plat-color-accents-mint)` | `var(--bn-plat-color-accents-mint)` | — | — |
| `color-accent-teal` | `var(--bn-plat-color-accents-teal)` | `var(--bn-plat-color-accents-teal)` | — | — | `var(--bn-plat-color-accents-teal)` | `var(--bn-plat-color-accents-teal)` | — | — |
| `color-accent-cyan` | `var(--bn-plat-color-accents-cyan)` | `var(--bn-plat-color-accents-cyan)` | — | — | `var(--bn-plat-color-accents-cyan)` | `var(--bn-plat-color-accents-cyan)` | — | — |
| `color-accent-blue` | `var(--bn-plat-color-accents-blue)` | `var(--bn-plat-color-accents-blue)` | — | — | `var(--bn-plat-color-accents-blue)` | `var(--bn-plat-color-accents-blue)` | — | — |
| `color-accent-indigo` | `var(--bn-plat-color-accents-indigo)` | `var(--bn-plat-color-accents-indigo)` | — | — | `var(--bn-plat-color-accents-indigo)` | `var(--bn-plat-color-accents-indigo)` | — | — |
| `color-accent-purple` | `var(--bn-plat-color-accents-purple)` | `var(--bn-plat-color-accents-purple)` | — | — | `var(--bn-plat-color-accents-purple)` | `var(--bn-plat-color-accents-purple)` | — | — |
| `color-accent-pink` | `var(--bn-plat-color-accents-pink)` | `var(--bn-plat-color-accents-pink)` | — | — | `var(--bn-plat-color-accents-pink)` | `var(--bn-plat-color-accents-pink)` | — | — |
| `color-accent-brown` | `var(--bn-plat-color-accents-brown)` | `var(--bn-plat-color-accents-brown)` | — | — | `var(--bn-plat-color-accents-brown)` | `var(--bn-plat-color-accents-brown)` | — | — |
| `color-accents-vibrant-blue` | — | — | — | — | `rgb(0, 120, 240)` | `rgb(10, 153, 255)` | `rgb(0, 115, 230)` | `rgb(51, 170, 255)` |
| `color-accents-vibrant-brown` | — | — | — | — | `rgb(158, 115, 84)` | `rgb(194, 150, 114)` | `rgb(145, 105, 77)` | `rgb(206, 171, 142)` |
| `color-accents-vibrant-cyan` | — | — | — | — | `rgb(0, 171, 207)` | `rgb(71, 216, 252)` | `rgb(0, 129, 156)` | `rgb(111, 225, 253)` |
| `color-accents-vibrant-green` | — | — | — | — | `rgb(38, 191, 77)` | `rgb(59, 219, 99)` | `rgb(26, 131, 53)` | `rgb(93, 225, 126)` |
| `color-accents-vibrant-indigo` | — | — | — | — | `rgb(92, 80, 230)` | `rgb(113, 99, 255)` | `rgb(59, 44, 225)` | `rgb(132, 119, 255)` |
| `color-accents-vibrant-mint` | — | — | — | — | `rgb(0, 189, 169)` | `rgb(45, 224, 205)` | `rgb(0, 128, 114)` | `rgb(81, 229, 213)` |
| `color-accents-vibrant-orange` | — | — | — | — | `rgb(245, 134, 37)` | `rgb(255, 158, 51)` | `rgb(182, 89, 8)` | `rgb(255, 177, 92)` |
| `color-accents-vibrant-pink` | — | — | — | — | `rgb(245, 35, 75)` | `rgb(255, 65, 105)` | `rgb(229, 10, 52)` | `rgb(255, 106, 137)` |
| `color-accents-vibrant-purple` | — | — | — | — | `rgb(183, 43, 201)` | `rgb(230, 71, 252)` | `rgb(152, 36, 167)` | `rgb(235, 111, 253)` |
| `color-accents-vibrant-red` | — | — | — | — | `rgb(245, 47, 50)` | `rgb(255, 71, 71)` | `rgb(230, 11, 14)` | `rgb(255, 112, 112)` |
| `color-accents-vibrant-teal` | — | — | — | — | `rgb(0, 179, 191)` | `rgb(45, 215, 224)` | `rgb(0, 131, 140)` | `rgb(81, 222, 229)` |
| `color-accents-vibrant-yellow` | — | — | — | — | `rgb(245, 194, 0)` | `rgb(255, 224, 20)` | `rgb(143, 113, 0)` | `rgb(255, 229, 61)` |
| `color-fills-opaque-primary` | — | — | — | — | `rgba(0, 0, 0, 0.102)` | `rgba(255, 255, 255, 0.102)` | `rgba(0, 0, 0, 0.163)` | `rgba(255, 255, 255, 0.163)` |
| `color-fills-opaque-quaternary` | — | — | — | — | `rgba(0, 0, 0, 0.031)` | `rgba(255, 255, 255, 0.031)` | `rgba(0, 0, 0, 0.099)` | `rgba(255, 255, 255, 0.077)` |
| `color-fills-opaque-quinary` | — | — | — | — | `rgba(0, 0, 0, 0.02)` | `rgba(255, 255, 255, 0.02)` | `rgba(0, 0, 0, 0.099)` | `rgba(255, 255, 255, 0.077)` |
| `color-fills-opaque-secondary` | — | — | — | — | `rgba(0, 0, 0, 0.078)` | `rgba(255, 255, 255, 0.078)` | `rgba(0, 0, 0, 0.125)` | `rgba(255, 255, 255, 0.125)` |
| `color-fills-opaque-tertiary` | — | — | — | — | `rgba(0, 0, 0, 0.051)` | `rgba(255, 255, 255, 0.051)` | `rgba(0, 0, 0, 0.099)` | `rgba(255, 255, 255, 0.082)` |
| `color-fills-vibrant-use-plus-lighter-darker-primary` | — | — | — | — | `rgb(217, 217, 217)` | `rgb(36, 36, 36)` | `rgb(115, 115, 115)` | `rgb(133, 133, 133)` |
| `color-fills-vibrant-use-plus-lighter-darker-quaternary` | — | — | — | — | `rgb(247, 247, 247)` | `rgb(9, 9, 9)` | `rgb(114, 114, 114)` | `rgb(137, 137, 137)` |
| `color-fills-vibrant-use-plus-lighter-darker-quinary` | — | — | — | — | `rgb(251, 251, 251)` | `rgb(7, 7, 7)` | `rgb(118, 118, 118)` | `rgb(135, 135, 135)` |
| `color-fills-vibrant-use-plus-lighter-darker-secondary` | — | — | — | — | `rgb(230, 230, 230)` | `rgb(20, 20, 20)` | `rgb(118, 118, 118)` | `rgb(137, 137, 137)` |
| `color-fills-vibrant-use-plus-lighter-darker-tertiary` | — | — | — | — | `rgb(242, 242, 242)` | `rgb(13, 13, 13)` | `rgb(114, 114, 114)` | `rgb(135, 135, 135)` |
| `color-labels-quinary` | — | — | — | — | `rgba(0, 0, 0, 0.051)` | `rgba(255, 255, 255, 0.051)` | `rgba(0, 0, 0, 0.417)` | `rgba(255, 255, 255, 0.33)` |
| `color-labels-seximal` | — | — | — | — | `rgba(0, 0, 0, 0.031)` | `rgba(255, 255, 255, 0.031)` | `rgba(0, 0, 0, 0.417)` | `rgba(255, 255, 255, 0.33)` |
| `color-labels-vibrant-use-plus-lighter-darker-primary` | — | — | — | — | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` | `rgb(26, 26, 26)` | `rgb(245, 245, 245)` |
| `color-labels-vibrant-use-plus-lighter-darker-quaternary` | — | — | — | — | `rgb(217, 217, 217)` | `rgb(38, 38, 38)` | `rgb(217, 217, 217)` | `rgb(38, 38, 38)` |
| `color-labels-vibrant-use-plus-lighter-darker-quinary` | — | — | — | — | `rgb(230, 230, 230)` | `rgb(17, 17, 17)` | `rgb(230, 230, 230)` | `rgb(17, 17, 17)` |
| `color-labels-vibrant-use-plus-lighter-darker-secondary` | — | — | — | — | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` | `rgb(114, 114, 114)` | `rgb(138, 138, 138)` |
| `color-labels-vibrant-use-plus-lighter-darker-tertiary` | — | — | — | — | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` | `rgb(191, 191, 191)` | `rgb(64, 64, 64)` |
| `color-labels-white` | — | — | — | — | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` |
| `color-miscellaneous-alerts-overlay` | — | — | — | — | `rgba(171, 171, 171, 0.6)` | `rgba(23, 23, 23, 0.62)` | `rgba(171, 171, 171, 0.75)` | `rgba(23, 23, 23, 0.775)` |
| `color-miscellaneous-progress-bars-track-stroke` | — | — | — | — | `rgba(0, 0, 0, 0.071)` | `rgba(255, 255, 255, 0.039)` | `rgba(0, 0, 0, 0.114)` | `rgba(255, 255, 255, 0.077)` |
| `color-miscellaneous-scrollbar` | — | — | — | — | `rgba(0, 0, 0, 0.502)` | `rgba(255, 255, 255, 0.549)` | `rgba(0, 0, 0, 0.803)` | `rgba(255, 255, 255, 0.878)` |
| `color-miscellaneous-sidebar-label-inactive` | — | — | — | — | `rgb(135, 135, 135)` | `rgb(102, 102, 102)` | `rgb(135, 135, 135)` | `rgb(102, 102, 102)` |
| `color-miscellaneous-tables-alternating-row-color` | — | — | — | — | `rgba(0, 0, 0, 0.051)` | `rgba(255, 255, 255, 0.051)` | `rgba(0, 0, 0, 0.099)` | `rgba(255, 255, 255, 0.082)` |
| `color-miscellaneous-tables-bg-selected-active` | — | — | — | — | `rgb(1, 101, 226)` | `rgb(1, 88, 210)` | `rgb(1, 83, 185)` | `rgb(49, 134, 254)` |
| `color-miscellaneous-tables-bg-selected-inactive` | — | — | — | — | `rgba(0, 0, 0, 0.141)` | `rgba(255, 255, 255, 0.18)` | `rgba(0, 0, 0, 0.226)` | `rgba(255, 255, 255, 0.288)` |
| `color-miscellaneous-tables-column-separator` | — | — | — | — | `rgba(0, 0, 0, 0.102)` | `rgba(255, 255, 255, 0.102)` | `rgba(0, 0, 0, 0.163)` | `rgba(255, 255, 255, 0.163)` |
| `color-miscellaneous-tooltips-inner-stroke` | — | — | — | — | `rgba(255, 255, 255, 0.0)` | `rgba(255, 255, 255, 0.149)` | `rgba(255, 255, 255, 0.9)` | `rgba(255, 255, 255, 0.238)` |
| `color-miscellaneous-tooltips-sidebar-bg-active` | — | — | — | — | `rgb(218, 230, 242)` | `rgb(20, 21, 23)` | `rgb(218, 230, 242)` | `rgb(20, 21, 23)` |
| `color-miscellaneous-tooltips-sidebar-bg-inactive` | — | — | — | — | `rgb(237, 244, 250)` | `rgb(19, 20, 20)` | `rgb(237, 244, 250)` | `rgb(19, 20, 20)` |
| `color-window-background` | — | — | — | — | `rgb(255, 255, 255)` | `rgb(30, 30, 30)` | `rgb(255, 255, 255)` | `rgb(30, 30, 30)` |
| `color-label-quinary` | — | — | — | — | `var(--bn-plat-color-labels-quinary)` | `var(--bn-plat-color-labels-quinary)` | — | — |
| `color-label-seximal` | — | — | — | — | `var(--bn-plat-color-labels-seximal)` | `var(--bn-plat-color-labels-seximal)` | — | — |

#### A.2.2 Typography — iOS kit (Dynamic Type Large) (63 tokens)

| Source token | iOS L | iOS D | iOS L+ | iOS D+ | mac L | mac D | mac L+ | mac D+ |
|---|---|---|---|---|---|---|---|---|
| `font-family` | `"SF Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif` | — | — | — | `"SF Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif` | — | — | — |
| `weight-regular` | `400` | — | — | — | `400` | — | — | — |
| `weight-medium` | `510` | — | — | — | `510` | — | — | — |
| `weight-semibold` | `590` | — | — | — | `590` | — | — | — |
| `weight-bold` | `700` | — | — | — | `700` | — | — | — |
| `weight-heavy` | `800` | — | — | — | `800` | — | — | — |
| `font-large-title-size` | `34px` | — | — | — | `26px` | — | — | — |
| `font-large-title-leading` | `41px` | — | — | — | `32px` | — | — | — |
| `font-large-title-tracking` | `0.4px` | — | — | — | `0px` | — | — | — |
| `font-large-title-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-large-title-emphasized-weight` | `700` | — | — | — | `700` | — | — | — |
| `font-title-1-size` | `28px` | — | — | — | `22px` | — | — | — |
| `font-title-1-leading` | `34px` | — | — | — | `26px` | — | — | — |
| `font-title-1-tracking` | `0.38px` | — | — | — | `0px` | — | — | — |
| `font-title-1-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-title-1-emphasized-weight` | `700` | — | — | — | `700` | — | — | — |
| `font-title-2-size` | `22px` | — | — | — | `17px` | — | — | — |
| `font-title-2-leading` | `28px` | — | — | — | `22px` | — | — | — |
| `font-title-2-tracking` | `-0.26px` | — | — | — | `0px` | — | — | — |
| `font-title-2-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-title-2-emphasized-weight` | `700` | — | — | — | `700` | — | — | — |
| `font-title-3-size` | `20px` | — | — | — | `15px` | — | — | — |
| `font-title-3-leading` | `25px` | — | — | — | `20px` | — | — | — |
| `font-title-3-tracking` | `-0.45px` | — | — | — | `0px` | — | — | — |
| `font-title-3-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-title-3-emphasized-weight` | `590` | — | — | — | `590` | — | — | — |
| `font-headline-size` | `17px` | — | — | — | `13px` | — | — | — |
| `font-headline-leading` | `22px` | — | — | — | `16px` | — | — | — |
| `font-headline-tracking` | `-0.43px` | — | — | — | `0px` | — | — | — |
| `font-headline-weight` | `590` | — | — | — | `700` | — | — | — |
| `font-body-size` | `17px` | — | — | — | `13px` | — | — | — |
| `font-body-leading` | `22px` | — | — | — | `16px` | — | — | — |
| `font-body-tracking` | `-0.43px` | — | — | — | `0px` | — | — | — |
| `font-body-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-body-emphasized-weight` | `590` | — | — | — | `590` | — | — | — |
| `font-callout-size` | `16px` | — | — | — | `12px` | — | — | — |
| `font-callout-leading` | `21px` | — | — | — | `15px` | — | — | — |
| `font-callout-tracking` | `-0.31px` | — | — | — | `0px` | — | — | — |
| `font-callout-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-callout-emphasized-weight` | `590` | — | — | — | `590` | — | — | — |
| `font-callout-emphasized-style` | `italic` | — | — | — | — | — | — | — |
| `font-subheadline-size` | `15px` | — | — | — | `11px` | — | — | — |
| `font-subheadline-leading` | `20px` | — | — | — | `14px` | — | — | — |
| `font-subheadline-tracking` | `-0.23px` | — | — | — | `0px` | — | — | — |
| `font-subheadline-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-subheadline-emphasized-weight` | `590` | — | — | — | `590` | — | — | — |
| `font-footnote-size` | `13px` | — | — | — | `10px` | — | — | — |
| `font-footnote-leading` | `18px` | — | — | — | `13px` | — | — | — |
| `font-footnote-tracking` | `-0.08px` | — | — | — | `0px` | — | — | — |
| `font-footnote-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-footnote-emphasized-weight` | `590` | — | — | — | `590` | — | — | — |
| `font-caption-1-size` | `12px` | — | — | — | `10px` | — | — | — |
| `font-caption-1-leading` | `16px` | — | — | — | `13px` | — | — | — |
| `font-caption-1-tracking` | `0px` | — | — | — | `0px` | — | — | — |
| `font-caption-1-weight` | `400` | — | — | — | `400` | — | — | — |
| `font-caption-1-emphasized-weight` | `590` | — | — | — | `510` | — | — | — |
| `font-caption-2-size` | `11px` | — | — | — | `10px` | — | — | — |
| `font-caption-2-leading` | `13px` | — | — | — | `13px` | — | — | — |
| `font-caption-2-tracking` | `0.06px` | — | — | — | `0px` | — | — | — |
| `font-caption-2-weight` | `400` | — | — | — | `510` | — | — | — |
| `font-caption-2-emphasized-weight` | `590` | — | — | — | `590` | — | — | — |
| `font-headline-emphasized-weight` | — | — | — | — | `800` | — | — | — |
| `font-title-2-emphasized-family` | — | — | — | — | `Inter, "SF Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif` | — | — | — |

#### A.2.3 Liquid Glass, blend, scroll edge (15 tokens)

| Source token | iOS L | iOS D | iOS L+ | iOS D+ | mac L | mac D | mac L+ | mac D+ |
|---|---|---|---|---|---|---|---|---|
| `blend-plus-lighter` | `plus-lighter` | — | — | — | `plus-lighter` | — | — | — |
| `blend-plus-darker` | `plus-darker` | — | — | — | `plus-darker` | — | — | — |
| `glass-refraction` | `70` | — | — | — | `70` | — | — | — |
| `glass-depth` | `30` | — | — | — | `30` | — | — | — |
| `glass-depth-medium` | `30` | — | — | — | `30` | — | — | — |
| `glass-dispersion` | `20` | — | — | — | `20` | — | — | — |
| `glass-splay` | `20` | — | — | — | `20` | — | — | — |
| `glass-splay-medium` | `20` | — | — | — | `20` | — | — | — |
| `glass-light-angle` | `0` | — | — | — | `0` | — | — | — |
| `glass-opacity` | `25` | — | — | — | `25` | — | — | — |
| `glass-opacity-unit` | `0.25` | — | — | — | `0.25` | — | — | — |
| `glass-frost-regular` | `6px` | — | — | — | `6px` | — | — | — |
| `glass-frost-medium` | `16px` | — | — | — | `16px` | — | — | — |
| `glass-frost-large` | `16px` | — | — | — | `16px` | — | — | — |
| `scroll-edge-blur` | `10px` | — | — | — | — | — | — | — |

#### A.2.4 Dimensions and control sizes (iOS base declares medium macOS control tokens too) (115 tokens)

| Source token | iOS L | iOS D | iOS L+ | iOS D+ | mac L | mac D | mac L+ | mac D+ |
|---|---|---|---|---|---|---|---|---|
| `activity-view-close-button-wxh` | `44px` | — | — | — | — | — | — | — |
| `activity-view-corner-radius-bottom` | `0px` | — | — | — | — | — | — | — |
| `activity-view-corner-radius-top` | `38px` | — | — | — | — | — | — | — |
| `activity-view-icon-spacing` | `25.333px` | — | — | — | — | — | — | — |
| `activity-view-margin-top` | `16px` | — | — | — | — | — | — | — |
| `activity-view-padding-bottom` | `0px` | — | — | — | — | — | — | — |
| `activity-view-padding-sides` | `0px` | — | — | — | — | — | — | — |
| `activity-view-padding-top` | `62px` | — | — | — | — | — | — | — |
| `activity-view-row-margin-sides` | `15px` | — | — | — | — | — | — | — |
| `activity-view-row-margin-top` | `16px` | — | — | — | — | — | — | — |
| `activity-view-thumbnail-inset` | `16px` | — | — | — | — | — | — | — |
| `activity-view-width` | `402px` | — | — | — | — | — | — | — |
| `app-icon-title-offset` | `0px` | — | — | — | — | — | — | — |
| `app-icon-w-d` | `64px` | — | — | — | — | — | — | — |
| `dock-radius` | `38px` | — | — | — | — | — | — | — |
| `grabber-height` | `4px` | — | — | — | — | — | — | — |
| `grabber-width` | `60px` | — | — | — | — | — | — | — |
| `home-indicator-height` | `5px` | — | — | — | — | — | — | — |
| `home-indicator-landscape-width` | `226px` | — | — | — | — | — | — | — |
| `home-indicator-portrait-width` | `144px` | — | — | — | — | — | — | — |
| `margin` | `16px` | — | — | — | — | — | — | — |
| `menus-control-group-item-spacing` | `5px` | — | — | — | — | — | — | — |
| `menus-control-group-padding-top` | `6px` | — | — | — | — | — | — | — |
| `menus-control-group-symbol-height` | `22px` | — | — | — | — | — | — | — |
| `menus-menu-items-label-and-subtitle-padding-left` | `0px` | — | — | — | — | — | — | — |
| `menus-menu-items-padding-sides` | `16px` | — | — | — | — | — | — | — |
| `menus-menu-items-padding-top-bottom` | `10px` | — | — | — | — | — | — | — |
| `menus-menu-items-separator-padding-bottom` | `10px` | — | — | — | — | — | — | — |
| `menus-menu-items-separator-padding-top` | `10px` | — | — | — | — | — | — | — |
| `menus-menu-items-subtitle-line-height` | `18px` | — | — | — | — | — | — | — |
| `menus-menu-items-title-font-size` | `17px` | — | — | — | — | — | — | — |
| `menus-menu-items-title-line-height` | `20px` | — | — | — | — | — | — | — |
| `menus-section-titles-bottom-padding` | `10px` | — | — | — | — | — | — | — |
| `menus-section-titles-font-size` | `13px` | — | — | — | — | — | — | — |
| `menus-section-titles-top-padding` | `4px` | — | — | — | — | — | — | — |
| `other-cut-corners-bl` | `30px` | — | — | — | — | — | — | — |
| `other-cut-corners-br` | `30px` | — | — | — | — | — | — | — |
| `other-cut-corners-tl` | `30px` | — | — | — | — | — | — | — |
| `other-cut-corners-tr` | `30px` | — | — | — | — | — | — | — |
| `popover-corner-radius` | `38px` | — | — | — | — | — | — | — |
| `readable-content-margin` | `260px` | — | — | — | — | — | — | — |
| `sheet-bottom-radius` | `58px` | — | — | — | — | — | — | — |
| `sheet-top-radius` | `38px` | — | — | — | — | — | — | — |
| `status-bar-height` | `62px` | — | — | — | — | — | — | — |
| `control-arrow-button-font-size` | `13px` | — | — | — | `13px` | — | — | — |
| `control-button-padding-horizontal` | `16px` | — | — | — | `16px` | — | — | — |
| `control-button-radius` | `6px` | — | — | — | `6px` | — | — | — |
| `control-checkboxes-height-checkmark` | `8.93px` | — | — | — | `8.93px` | — | — | — |
| `control-checkboxes-radius` | `5.5px` | — | — | — | `5.5px` | — | — | — |
| `control-checkboxes-width` | `16px` | — | — | — | `16px` | — | — | — |
| `control-checkboxes-width-checkmark` | `9.31px` | — | — | — | `9.31px` | — | — | — |
| `control-color-well-height` | `24px` | — | — | — | `24px` | — | — | — |
| `control-color-well-width` | `48px` | — | — | — | `48px` | — | — | — |
| `control-combo-button-font-size-chevron` | `11px` | — | — | — | `11px` | — | — | — |
| `control-combo-button-inset` | `2px` | — | — | — | `2px` | — | — | — |
| `control-combo-button-radius-button` | `4.5px` | — | — | — | `4.5px` | — | — | — |
| `control-combo-button-text-inset-right` | `28px` | — | — | — | `28px` | — | — | — |
| `control-combo-button-width-button` | `24px` | — | — | — | `24px` | — | — | — |
| `control-cursor-height` | `18px` | — | — | — | `18px` | — | — | — |
| `control-dial-height-knob` | `6px` | — | — | — | `6px` | — | — | — |
| `control-dial-inset-knob` | `3px` | — | — | — | `3px` | — | — | — |
| `control-disclosure-font-size` | `13px` | — | — | — | `13px` | — | — | — |
| `control-disclosure-radius` | `6px` | — | — | — | `6px` | — | — | — |
| `control-fields-font-size-search-glyph` | `13px` | — | — | — | `13px` | — | — | — |
| `control-fields-inset-left` | `8px` | — | — | — | `8px` | — | — | — |
| `control-fields-inset-right` | `8px` | — | — | — | `8px` | — | — | — |
| `control-fields-leading-search-glyph` | `15px` | — | — | — | `15px` | — | — | — |
| `control-global-font-size` | `13px` | — | — | — | `13px` | — | — | — |
| `control-global-height` | `24px` | — | — | — | `24px` | — | — | — |
| `control-global-radius` | `6px` | — | — | — | `6px` | — | — | — |
| `control-menu-font-size` | `13px` | — | — | — | `13px` | — | — | — |
| `control-menu-font-size-symbol` | `13px` | — | — | — | `13px` | — | — | — |
| `control-menu-height` | `24px` | — | — | — | `24px` | — | — | — |
| `control-menu-inset-bottom-header` | `4px` | — | — | — | `4px` | — | — | — |
| `control-menu-inset-left-header` | `20px` | — | — | — | `20px` | — | — | — |
| `control-menu-inset-top-header` | `5px` | — | — | — | `5px` | — | — | — |
| `control-menu-width-symbol` | `12px` | — | — | — | `12px` | — | — | — |
| `control-popup-font-size-chevron` | `11px` | — | — | — | `11px` | — | — | — |
| `control-popup-inset-left` | `12px` | — | — | — | `12px` | — | — | — |
| `control-radio-button-height-dash` | `2px` | — | — | — | `2px` | — | — | — |
| `control-radio-button-spacing` | `3px` | — | — | — | `3px` | — | — | — |
| `control-radio-button-width` | `16px` | — | — | — | `16px` | — | — | — |
| `control-radio-button-width-dash` | `6.5px` | — | — | — | `6.5px` | — | — | — |
| `control-radio-button-width-dot` | `4.8px` | — | — | — | `4.8px` | — | — | — |
| `control-segmented-control-height-separator` | `14px` | — | — | — | `14px` | — | — | — |
| `control-segmented-control-margins` | `10px` | — | — | — | `10px` | — | — | — |
| `control-slider-knob-non-ticked-slider-height` | `16px` | — | — | — | `16px` | — | — | — |
| `control-slider-knob-non-ticked-slider-height-clicked` | `20px` | — | — | — | `20px` | — | — | — |
| `control-slider-knob-non-ticked-slider-inset` | `0px` | — | — | — | `0px` | — | — | — |
| `control-slider-knob-non-ticked-slider-width` | `20px` | — | — | — | `20px` | — | — | — |
| `control-slider-knob-non-ticked-slider-width-clicked` | `25px` | — | — | — | `25px` | — | — | — |
| `control-slider-knob-ticked-slider-height` | `16px` | — | — | — | `16px` | — | — | — |
| `control-slider-knob-ticked-slider-height-clicked` | `20px` | — | — | — | `20px` | — | — | — |
| `control-slider-knob-ticked-slider-width` | `20px` | — | — | — | `20px` | — | — | — |
| `control-slider-knob-ticked-slider-width-clicked` | `25px` | — | — | — | `25px` | — | — | — |
| `control-slider-track-inset-horizontal` | `1px` | — | — | — | `1px` | — | — | — |
| `control-slider-track-inset-vertical` | `1px` | — | — | — | `1px` | — | — | — |
| `control-slider-track-tick-spacing` | `2px` | — | — | — | `2px` | — | — | — |
| `control-stepper-font-size` | `12px` | — | — | — | `12px` | — | — | — |
| `control-stepper-radius` | `6px` | — | — | — | `6px` | — | — | — |
| `control-stepper-width` | `20px` | — | — | — | `20px` | — | — | — |
| `control-stepper-width-separator` | `14px` | — | — | — | `14px` | — | — | — |
| `control-toggle-switch-knob-clicked-height` | `31px` | — | — | — | `31px` | — | — | — |
| `control-toggle-switch-knob-clicked-width` | `50px` | — | — | — | `50px` | — | — | — |
| `control-toggle-switch-knob-height` | `20px` | — | — | — | `20px` | — | — | — |
| `control-toggle-switch-knob-width` | `32px` | — | — | — | `32px` | — | — | — |
| `control-toggle-switch-track-height` | `24px` | — | — | — | `24px` | — | — | — |
| `control-toggle-switch-track-width` | `54px` | — | — | — | `54px` | — | — | — |
| `material-ultrathin` | — | — | — | — | `rgba(246, 246, 246, 0.36)` | `rgba(0, 0, 0, 0.1)` | — | — |
| `material-thin` | — | — | — | — | `rgba(246, 246, 246, 0.48)` | `rgba(0, 0, 0, 0.2)` | — | — |
| `material-medium` | — | — | — | — | `rgba(246, 246, 246, 0.6)` | `rgba(0, 0, 0, 0.29)` | — | — |
| `material-thick` | — | — | — | — | `rgba(246, 246, 246, 0.72)` | `rgba(0, 0, 0, 0.4)` | — | — |
| `material-ultrathick` | — | — | — | — | `rgba(236, 236, 236, 0.88)` | `rgba(0, 0, 0, 0.5)` | — | — |
| `material-ultrathick-dodge` | — | — | — | — | `rgb(51, 51, 51)` | — | — | — |
| `material-ultrathick-dodge-blend` | — | — | — | — | `plus-lighter` | — | — | — |

### A.3 Platform device overrides (iOS light base)

**device=ipad** — 44 declarations, 29 differ from the base

| Source token | Value | Base |
|---|---|---|
| `activity-view-close-button-wxh` | `44px` | (same) |
| `activity-view-corner-radius-bottom` | `0px` | (same) |
| `activity-view-corner-radius-top` | `38px` | (same) |
| `activity-view-icon-spacing` | `23px` | `25.333px` |
| `activity-view-margin-top` | `16px` | (same) |
| `activity-view-padding-bottom` | `0px` | (same) |
| `activity-view-padding-sides` | `0px` | (same) |
| `activity-view-padding-top` | `62px` | (same) |
| `activity-view-row-margin-sides` | `14px` | `15px` |
| `activity-view-row-margin-top` | `18px` | `16px` |
| `activity-view-thumbnail-inset` | `16px` | (same) |
| `activity-view-width` | `402px` | (same) |
| `app-icon-title-offset` | `0px` | (same) |
| `app-icon-w-d` | `68px` | `64px` |
| `dock-radius` | `38px` | (same) |
| `grabber-height` | `4px` | (same) |
| `grabber-width` | `60px` | (same) |
| `home-indicator-height` | `5.5px` | `5px` |
| `home-indicator-landscape-width` | `315px` | `226px` |
| `home-indicator-portrait-width` | `273px` | `144px` |
| `margin` | `20px` | `16px` |
| `menus-control-group-item-spacing` | `1px` | `5px` |
| `menus-control-group-padding-top` | `9px` | `6px` |
| `menus-control-group-symbol-height` | `19px` | `22px` |
| `menus-menu-items-label-and-subtitle-padding-left` | `4px` | `0px` |
| `menus-menu-items-padding-sides` | `8px` | `16px` |
| `menus-menu-items-padding-top-bottom` | `11px` | `10px` |
| `menus-menu-items-separator-padding-bottom` | `9px` | `10px` |
| `menus-menu-items-separator-padding-top` | `8px` | `10px` |
| `menus-menu-items-subtitle-line-height` | `16px` | `18px` |
| `menus-menu-items-title-font-size` | `15px` | `17px` |
| `menus-menu-items-title-line-height` | `18px` | `20px` |
| `menus-section-titles-bottom-padding` | `7px` | `10px` |
| `menus-section-titles-font-size` | `12px` | `13px` |
| `menus-section-titles-top-padding` | `5px` | `4px` |
| `other-cut-corners-bl` | `2px` | `30px` |
| `other-cut-corners-br` | `2px` | `30px` |
| `other-cut-corners-tl` | `2px` | `30px` |
| `other-cut-corners-tr` | `2px` | `30px` |
| `popover-corner-radius` | `38px` | (same) |
| `readable-content-margin` | `260px` | (same) |
| `sheet-bottom-radius` | `32px` | `58px` |
| `sheet-top-radius` | `32px` | `38px` |
| `status-bar-height` | `32px` | `62px` |

**device=duo-inner-landscape** — 44 declarations, 16 differ from the base

| Source token | Value | Base |
|---|---|---|
| `activity-view-close-button-wxh` | `48px` | `44px` |
| `activity-view-corner-radius-bottom` | `38px` | `0px` |
| `activity-view-corner-radius-top` | `38px` | (same) |
| `activity-view-icon-spacing` | `34px` | `25.333px` |
| `activity-view-margin-top` | `16px` | (same) |
| `activity-view-padding-bottom` | `30px` | `0px` |
| `activity-view-padding-sides` | `250px` | `0px` |
| `activity-view-padding-top` | `246px` | `62px` |
| `activity-view-row-margin-sides` | `26px` | `15px` |
| `activity-view-row-margin-top` | `16px` | (same) |
| `activity-view-thumbnail-inset` | `24px` | `16px` |
| `activity-view-width` | `541px` | `402px` |
| `app-icon-title-offset` | `0px` | (same) |
| `app-icon-w-d` | `60px` | `64px` |
| `dock-radius` | `24px` | `38px` |
| `grabber-height` | `4px` | (same) |
| `grabber-width` | `60px` | (same) |
| `home-indicator-height` | `5px` | (same) |
| `home-indicator-landscape-width` | `226px` | (same) |
| `home-indicator-portrait-width` | `144px` | (same) |
| `margin` | `20px` | `16px` |
| `menus-control-group-item-spacing` | `5px` | (same) |
| `menus-control-group-padding-top` | `6px` | (same) |
| `menus-control-group-symbol-height` | `22px` | (same) |
| `menus-menu-items-label-and-subtitle-padding-left` | `0px` | (same) |
| `menus-menu-items-padding-sides` | `16px` | (same) |
| `menus-menu-items-padding-top-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-top` | `10px` | (same) |
| `menus-menu-items-subtitle-line-height` | `18px` | (same) |
| `menus-menu-items-title-font-size` | `17px` | (same) |
| `menus-menu-items-title-line-height` | `20px` | (same) |
| `menus-section-titles-bottom-padding` | `10px` | (same) |
| `menus-section-titles-font-size` | `13px` | (same) |
| `menus-section-titles-top-padding` | `4px` | (same) |
| `other-cut-corners-bl` | `20px` | `30px` |
| `other-cut-corners-br` | `20px` | `30px` |
| `other-cut-corners-tl` | `20px` | `30px` |
| `other-cut-corners-tr` | `20px` | `30px` |
| `popover-corner-radius` | `38px` | (same) |
| `readable-content-margin` | `260px` | (same) |
| `sheet-bottom-radius` | `58px` | (same) |
| `sheet-top-radius` | `38px` | (same) |
| `status-bar-height` | `62px` | (same) |

**device=duo-inner-portrait** — 44 declarations, 16 differ from the base

| Source token | Value | Base |
|---|---|---|
| `activity-view-close-button-wxh` | `48px` | `44px` |
| `activity-view-corner-radius-bottom` | `38px` | `0px` |
| `activity-view-corner-radius-top` | `38px` | (same) |
| `activity-view-icon-spacing` | `34.667px` | `25.333px` |
| `activity-view-margin-top` | `16px` | (same) |
| `activity-view-padding-bottom` | `30px` | `0px` |
| `activity-view-padding-sides` | `109px` | `0px` |
| `activity-view-padding-top` | `528px` | `62px` |
| `activity-view-row-margin-sides` | `24px` | `15px` |
| `activity-view-row-margin-top` | `16px` | (same) |
| `activity-view-thumbnail-inset` | `24px` | `16px` |
| `activity-view-width` | `541px` | `402px` |
| `app-icon-title-offset` | `0px` | (same) |
| `app-icon-w-d` | `60px` | `64px` |
| `dock-radius` | `32px` | `38px` |
| `grabber-height` | `4px` | (same) |
| `grabber-width` | `60px` | (same) |
| `home-indicator-height` | `5px` | (same) |
| `home-indicator-landscape-width` | `226px` | (same) |
| `home-indicator-portrait-width` | `144px` | (same) |
| `margin` | `20px` | `16px` |
| `menus-control-group-item-spacing` | `5px` | (same) |
| `menus-control-group-padding-top` | `6px` | (same) |
| `menus-control-group-symbol-height` | `22px` | (same) |
| `menus-menu-items-label-and-subtitle-padding-left` | `0px` | (same) |
| `menus-menu-items-padding-sides` | `16px` | (same) |
| `menus-menu-items-padding-top-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-top` | `10px` | (same) |
| `menus-menu-items-subtitle-line-height` | `18px` | (same) |
| `menus-menu-items-title-font-size` | `17px` | (same) |
| `menus-menu-items-title-line-height` | `20px` | (same) |
| `menus-section-titles-bottom-padding` | `10px` | (same) |
| `menus-section-titles-font-size` | `13px` | (same) |
| `menus-section-titles-top-padding` | `4px` | (same) |
| `other-cut-corners-bl` | `20px` | `30px` |
| `other-cut-corners-br` | `20px` | `30px` |
| `other-cut-corners-tl` | `20px` | `30px` |
| `other-cut-corners-tr` | `20px` | `30px` |
| `popover-corner-radius` | `38px` | (same) |
| `readable-content-margin` | `260px` | (same) |
| `sheet-bottom-radius` | `58px` | (same) |
| `sheet-top-radius` | `38px` | (same) |
| `status-bar-height` | `62px` | (same) |

**device=duo-outer-landscape** — 44 declarations, 14 differ from the base

| Source token | Value | Base |
|---|---|---|
| `activity-view-close-button-wxh` | `48px` | `44px` |
| `activity-view-corner-radius-bottom` | `0px` | (same) |
| `activity-view-corner-radius-top` | `42px` | `38px` |
| `activity-view-icon-spacing` | `36px` | `25.333px` |
| `activity-view-margin-top` | `16px` | (same) |
| `activity-view-padding-bottom` | `0px` | (same) |
| `activity-view-padding-sides` | `8px` | `0px` |
| `activity-view-padding-top` | `90px` | `62px` |
| `activity-view-row-margin-sides` | `28px` | `15px` |
| `activity-view-row-margin-top` | `16px` | (same) |
| `activity-view-thumbnail-inset` | `28px` | `16px` |
| `activity-view-width` | `402px` | (same) |
| `app-icon-title-offset` | `0px` | (same) |
| `app-icon-w-d` | `60px` | `64px` |
| `dock-radius` | `24px` | `38px` |
| `grabber-height` | `4px` | (same) |
| `grabber-width` | `60px` | (same) |
| `home-indicator-height` | `5px` | (same) |
| `home-indicator-landscape-width` | `226px` | (same) |
| `home-indicator-portrait-width` | `144px` | (same) |
| `margin` | `20px` | `16px` |
| `menus-control-group-item-spacing` | `5px` | (same) |
| `menus-control-group-padding-top` | `6px` | (same) |
| `menus-control-group-symbol-height` | `22px` | (same) |
| `menus-menu-items-label-and-subtitle-padding-left` | `0px` | (same) |
| `menus-menu-items-padding-sides` | `16px` | (same) |
| `menus-menu-items-padding-top-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-top` | `10px` | (same) |
| `menus-menu-items-subtitle-line-height` | `18px` | (same) |
| `menus-menu-items-title-font-size` | `17px` | (same) |
| `menus-menu-items-title-line-height` | `20px` | (same) |
| `menus-section-titles-bottom-padding` | `10px` | (same) |
| `menus-section-titles-font-size` | `13px` | (same) |
| `menus-section-titles-top-padding` | `4px` | (same) |
| `other-cut-corners-bl` | `20px` | `30px` |
| `other-cut-corners-br` | `20px` | `30px` |
| `other-cut-corners-tl` | `0px` | `30px` |
| `other-cut-corners-tr` | `0px` | `30px` |
| `popover-corner-radius` | `38px` | (same) |
| `readable-content-margin` | `260px` | (same) |
| `sheet-bottom-radius` | `58px` | (same) |
| `sheet-top-radius` | `38px` | (same) |
| `status-bar-height` | `62px` | (same) |

**device=duo-outer-portrait** — 44 declarations, 14 differ from the base

| Source token | Value | Base |
|---|---|---|
| `activity-view-close-button-wxh` | `48px` | `44px` |
| `activity-view-corner-radius-bottom` | `0px` | (same) |
| `activity-view-corner-radius-top` | `40px` | `38px` |
| `activity-view-icon-spacing` | `34px` | `25.333px` |
| `activity-view-margin-top` | `16px` | (same) |
| `activity-view-padding-bottom` | `0px` | (same) |
| `activity-view-padding-sides` | `8px` | `0px` |
| `activity-view-padding-top` | `90px` | `62px` |
| `activity-view-row-margin-sides` | `22px` | `15px` |
| `activity-view-row-margin-top` | `16px` | (same) |
| `activity-view-thumbnail-inset` | `22px` | `16px` |
| `activity-view-width` | `402px` | (same) |
| `app-icon-title-offset` | `0px` | (same) |
| `app-icon-w-d` | `60px` | `64px` |
| `dock-radius` | `24px` | `38px` |
| `grabber-height` | `4px` | (same) |
| `grabber-width` | `60px` | (same) |
| `home-indicator-height` | `5px` | (same) |
| `home-indicator-landscape-width` | `226px` | (same) |
| `home-indicator-portrait-width` | `144px` | (same) |
| `margin` | `20px` | `16px` |
| `menus-control-group-item-spacing` | `5px` | (same) |
| `menus-control-group-padding-top` | `6px` | (same) |
| `menus-control-group-symbol-height` | `22px` | (same) |
| `menus-menu-items-label-and-subtitle-padding-left` | `0px` | (same) |
| `menus-menu-items-padding-sides` | `16px` | (same) |
| `menus-menu-items-padding-top-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-bottom` | `10px` | (same) |
| `menus-menu-items-separator-padding-top` | `10px` | (same) |
| `menus-menu-items-subtitle-line-height` | `18px` | (same) |
| `menus-menu-items-title-font-size` | `17px` | (same) |
| `menus-menu-items-title-line-height` | `20px` | (same) |
| `menus-section-titles-bottom-padding` | `10px` | (same) |
| `menus-section-titles-font-size` | `13px` | (same) |
| `menus-section-titles-top-padding` | `4px` | (same) |
| `other-cut-corners-bl` | `0px` | `30px` |
| `other-cut-corners-br` | `20px` | `30px` |
| `other-cut-corners-tl` | `0px` | `30px` |
| `other-cut-corners-tr` | `20px` | `30px` |
| `popover-corner-radius` | `38px` | (same) |
| `readable-content-margin` | `260px` | (same) |
| `sheet-bottom-radius` | `58px` | (same) |
| `sheet-top-radius` | `38px` | (same) |
| `status-bar-height` | `62px` | (same) |

### A.4 Platform Dynamic Type sizes (iOS light base; `large` is the base)

**type=xsmall** — 55 declarations, 20 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `31px` | `34px` |
| `font-large-title-leading` | `38px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `25px` | `28px` |
| `font-title-1-leading` | `31px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `19px` | `22px` |
| `font-title-2-leading` | `23px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `17px` | `20px` |
| `font-title-3-leading` | `22px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `14px` | `17px` |
| `font-headline-leading` | `19px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `14px` | `17px` |
| `font-body-leading` | `19px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `13px` | `16px` |
| `font-callout-leading` | `18px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `12px` | `15px` |
| `font-subheadline-leading` | `16px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `12px` | `13px` |
| `font-footnote-leading` | `16px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `11px` | `12px` |
| `font-caption-1-leading` | `13px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `11px` | (same) |
| `font-caption-2-leading` | `13px` | (same) |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=small** — 55 declarations, 20 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `32px` | `34px` |
| `font-large-title-leading` | `39px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `26px` | `28px` |
| `font-title-1-leading` | `32px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `20px` | `22px` |
| `font-title-2-leading` | `24px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `18px` | `20px` |
| `font-title-3-leading` | `23px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `15px` | `17px` |
| `font-headline-leading` | `20px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `15px` | `17px` |
| `font-body-leading` | `20px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `14px` | `16px` |
| `font-callout-leading` | `19px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `13px` | `15px` |
| `font-subheadline-leading` | `18px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `12px` | `13px` |
| `font-footnote-leading` | `16px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `11px` | `12px` |
| `font-caption-1-leading` | `13px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `11px` | (same) |
| `font-caption-2-leading` | `13px` | (same) |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=medium** — 55 declarations, 19 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `33px` | `34px` |
| `font-large-title-leading` | `40px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `27px` | `28px` |
| `font-title-1-leading` | `33px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `21px` | `22px` |
| `font-title-2-leading` | `28px` | (same) |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `19px` | `20px` |
| `font-title-3-leading` | `24px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `16px` | `17px` |
| `font-headline-leading` | `21px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `16px` | `17px` |
| `font-body-leading` | `21px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `15px` | `16px` |
| `font-callout-leading` | `20px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `14px` | `15px` |
| `font-subheadline-leading` | `19px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `12px` | `13px` |
| `font-footnote-leading` | `16px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `11px` | `12px` |
| `font-caption-1-leading` | `13px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `11px` | (same) |
| `font-caption-2-leading` | `13px` | (same) |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=xlarge** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `36px` | `34px` |
| `font-large-title-leading` | `43px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `30px` | `28px` |
| `font-title-1-leading` | `36px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `24px` | `22px` |
| `font-title-2-leading` | `30px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `22px` | `20px` |
| `font-title-3-leading` | `28px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `19px` | `17px` |
| `font-headline-leading` | `24px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `19px` | `17px` |
| `font-body-leading` | `24px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `18px` | `16px` |
| `font-callout-leading` | `23px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `17px` | `15px` |
| `font-subheadline-leading` | `22px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `15px` | `13px` |
| `font-footnote-leading` | `20px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `14px` | `12px` |
| `font-caption-1-leading` | `19px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `13px` | `11px` |
| `font-caption-2-leading` | `18px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=xxlarge** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `38px` | `34px` |
| `font-large-title-leading` | `46px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `32px` | `28px` |
| `font-title-1-leading` | `39px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `26px` | `22px` |
| `font-title-2-leading` | `32px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `24px` | `20px` |
| `font-title-3-leading` | `30px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `21px` | `17px` |
| `font-headline-leading` | `26px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `21px` | `17px` |
| `font-body-leading` | `26px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `20px` | `16px` |
| `font-callout-leading` | `24px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `19px` | `15px` |
| `font-subheadline-leading` | `24px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `17px` | `13px` |
| `font-footnote-leading` | `22px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `16px` | `12px` |
| `font-caption-1-leading` | `21px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `15px` | `11px` |
| `font-caption-2-leading` | `20px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=xxxlarge** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `40px` | `34px` |
| `font-large-title-leading` | `48px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `34px` | `28px` |
| `font-title-1-leading` | `41px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `28px` | `22px` |
| `font-title-2-leading` | `34px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `26px` | `20px` |
| `font-title-3-leading` | `32px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `23px` | `17px` |
| `font-headline-leading` | `29px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `23px` | `17px` |
| `font-body-leading` | `29px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `22px` | `16px` |
| `font-callout-leading` | `28px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `21px` | `15px` |
| `font-subheadline-leading` | `28px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `19px` | `13px` |
| `font-footnote-leading` | `24px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `18px` | `12px` |
| `font-caption-1-leading` | `23px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `17px` | `11px` |
| `font-caption-2-leading` | `22px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=ax1** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `44px` | `34px` |
| `font-large-title-leading` | `52px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `38px` | `28px` |
| `font-title-1-leading` | `46px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `34px` | `22px` |
| `font-title-2-leading` | `41px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `31px` | `20px` |
| `font-title-3-leading` | `38px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `28px` | `17px` |
| `font-headline-leading` | `34px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `28px` | `17px` |
| `font-body-leading` | `34px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `26px` | `16px` |
| `font-callout-leading` | `32px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `25px` | `15px` |
| `font-subheadline-leading` | `31px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `23px` | `13px` |
| `font-footnote-leading` | `29px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `22px` | `12px` |
| `font-caption-1-leading` | `28px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `20px` | `11px` |
| `font-caption-2-leading` | `25px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=ax2** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `48px` | `34px` |
| `font-large-title-leading` | `57px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `43px` | `28px` |
| `font-title-1-leading` | `51px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `43px` | `22px` |
| `font-title-2-leading` | `51px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `37px` | `20px` |
| `font-title-3-leading` | `44px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `33px` | `17px` |
| `font-headline-leading` | `40px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `33px` | `17px` |
| `font-body-leading` | `40px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `32px` | `16px` |
| `font-callout-leading` | `39px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `30px` | `15px` |
| `font-subheadline-leading` | `37px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `27px` | `13px` |
| `font-footnote-leading` | `33px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `26px` | `12px` |
| `font-caption-1-leading` | `32px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `24px` | `11px` |
| `font-caption-2-leading` | `30px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=ax3** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `52px` | `34px` |
| `font-large-title-leading` | `61px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `48px` | `28px` |
| `font-title-1-leading` | `57px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `44px` | `22px` |
| `font-title-2-leading` | `52px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `43px` | `20px` |
| `font-title-3-leading` | `51px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `40px` | `17px` |
| `font-headline-leading` | `48px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `40px` | `17px` |
| `font-body-leading` | `48px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `38px` | `16px` |
| `font-callout-leading` | `46px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `36px` | `15px` |
| `font-subheadline-leading` | `43px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `33px` | `13px` |
| `font-footnote-leading` | `40px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `32px` | `12px` |
| `font-caption-1-leading` | `39px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `29px` | `11px` |
| `font-caption-2-leading` | `35px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=ax4** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `56px` | `34px` |
| `font-large-title-leading` | `66px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `53px` | `28px` |
| `font-title-1-leading` | `62px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `50px` | `22px` |
| `font-title-2-leading` | `59px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `43px` | `20px` |
| `font-title-3-leading` | `51px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `47px` | `17px` |
| `font-headline-leading` | `56px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `47px` | `17px` |
| `font-body-leading` | `56px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `44px` | `16px` |
| `font-callout-leading` | `52px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `42px` | `15px` |
| `font-subheadline-leading` | `50px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `38px` | `13px` |
| `font-footnote-leading` | `46px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `37px` | `12px` |
| `font-caption-1-leading` | `44px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `34px` | `11px` |
| `font-caption-2-leading` | `41px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

**type=ax5** — 55 declarations, 22 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-size` | `60px` | `34px` |
| `font-large-title-leading` | `70px` | `41px` |
| `font-large-title-tracking` | `0.4px` | (same) |
| `font-large-title-weight` | `400` | (same) |
| `font-large-title-emphasized-weight` | `700` | (same) |
| `font-title-1-size` | `58px` | `28px` |
| `font-title-1-leading` | `68px` | `34px` |
| `font-title-1-tracking` | `0.38px` | (same) |
| `font-title-1-weight` | `400` | (same) |
| `font-title-1-emphasized-weight` | `700` | (same) |
| `font-title-2-size` | `56px` | `22px` |
| `font-title-2-leading` | `66px` | `28px` |
| `font-title-2-tracking` | `-0.26px` | (same) |
| `font-title-2-weight` | `400` | (same) |
| `font-title-2-emphasized-weight` | `700` | (same) |
| `font-title-3-size` | `55px` | `20px` |
| `font-title-3-leading` | `65px` | `25px` |
| `font-title-3-tracking` | `-0.45px` | (same) |
| `font-title-3-weight` | `400` | (same) |
| `font-title-3-emphasized-weight` | `590` | (same) |
| `font-headline-size` | `53px` | `17px` |
| `font-headline-leading` | `62px` | `22px` |
| `font-headline-tracking` | `-0.43px` | (same) |
| `font-headline-weight` | `590` | (same) |
| `font-body-size` | `53px` | `17px` |
| `font-body-leading` | `62px` | `22px` |
| `font-body-tracking` | `-0.43px` | (same) |
| `font-body-weight` | `400` | (same) |
| `font-body-emphasized-weight` | `590` | (same) |
| `font-callout-size` | `51px` | `16px` |
| `font-callout-leading` | `60px` | `21px` |
| `font-callout-tracking` | `-0.31px` | (same) |
| `font-callout-weight` | `400` | (same) |
| `font-callout-emphasized-weight` | `590` | (same) |
| `font-callout-emphasized-style` | `italic` | (same) |
| `font-subheadline-size` | `49px` | `15px` |
| `font-subheadline-leading` | `58px` | `20px` |
| `font-subheadline-tracking` | `-0.23px` | (same) |
| `font-subheadline-weight` | `400` | (same) |
| `font-subheadline-emphasized-weight` | `590` | (same) |
| `font-footnote-size` | `44px` | `13px` |
| `font-footnote-leading` | `52px` | `18px` |
| `font-footnote-tracking` | `-0.08px` | (same) |
| `font-footnote-weight` | `400` | (same) |
| `font-footnote-emphasized-weight` | `590` | (same) |
| `font-caption-1-size` | `43px` | `12px` |
| `font-caption-1-leading` | `51px` | `16px` |
| `font-caption-1-tracking` | `0px` | (same) |
| `font-caption-1-weight` | `400` | (same) |
| `font-caption-1-emphasized-weight` | `590` | (same) |
| `font-caption-2-size` | `40px` | `11px` |
| `font-caption-2-leading` | `48px` | `13px` |
| `font-caption-2-tracking` | `0.06px` | (same) |
| `font-caption-2-weight` | `400` | (same) |
| `font-caption-2-emphasized-weight` | `590` | (same) |

### A.5 Platform leading — loose and tight per type size

**type=xsmall, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `40px` | — |
| `font-title-1-leading` | `33px` | — |
| `font-title-2-leading` | `25px` | — |
| `font-title-3-leading` | `24px` | — |
| `font-headline-leading` | `21px` | — |
| `font-body-leading` | `21px` | — |
| `font-callout-leading` | `20px` | — |
| `font-subheadline-leading` | `18px` | — |
| `font-footnote-leading` | `18px` | — |
| `font-caption-1-leading` | `15px` | — |
| `font-caption-2-leading` | `15px` | — |

**type=small, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `41px` | — |
| `font-title-1-leading` | `34px` | — |
| `font-title-2-leading` | `26px` | — |
| `font-title-3-leading` | `25px` | — |
| `font-headline-leading` | `22px` | — |
| `font-body-leading` | `22px` | — |
| `font-callout-leading` | `21px` | — |
| `font-subheadline-leading` | `20px` | — |
| `font-footnote-leading` | `18px` | — |
| `font-caption-1-leading` | `15px` | — |
| `font-caption-2-leading` | `15px` | — |

**type=medium, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `42px` | — |
| `font-title-1-leading` | `35px` | — |
| `font-title-2-leading` | `30px` | — |
| `font-title-3-leading` | `26px` | — |
| `font-headline-leading` | `23px` | — |
| `font-body-leading` | `23px` | — |
| `font-callout-leading` | `22px` | — |
| `font-subheadline-leading` | `21px` | — |
| `font-footnote-leading` | `18px` | — |
| `font-caption-1-leading` | `15px` | — |
| `font-caption-2-leading` | `15px` | — |

**type=large, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `43px` | — |
| `font-title-1-leading` | `36px` | — |
| `font-title-2-leading` | `30px` | — |
| `font-title-3-leading` | `27px` | — |
| `font-headline-leading` | `24px` | — |
| `font-body-leading` | `24px` | — |
| `font-callout-leading` | `23px` | — |
| `font-subheadline-leading` | `22px` | — |
| `font-footnote-leading` | `20px` | — |
| `font-caption-1-leading` | `18px` | — |
| `font-caption-2-leading` | `15px` | — |

**type=xlarge, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `45px` | — |
| `font-title-1-leading` | `38px` | — |
| `font-title-2-leading` | `32px` | — |
| `font-title-3-leading` | `30px` | — |
| `font-headline-leading` | `26px` | — |
| `font-body-leading` | `26px` | — |
| `font-callout-leading` | `25px` | — |
| `font-subheadline-leading` | `24px` | — |
| `font-footnote-leading` | `22px` | — |
| `font-caption-1-leading` | `21px` | — |
| `font-caption-2-leading` | `20px` | — |

**type=xxlarge, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `48px` | — |
| `font-title-1-leading` | `41px` | — |
| `font-title-2-leading` | `34px` | — |
| `font-title-3-leading` | `32px` | — |
| `font-headline-leading` | `28px` | — |
| `font-body-leading` | `28px` | — |
| `font-callout-leading` | `26px` | — |
| `font-subheadline-leading` | `26px` | — |
| `font-footnote-leading` | `24px` | — |
| `font-caption-1-leading` | `23px` | — |
| `font-caption-2-leading` | `22px` | — |

**type=xxxlarge, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `50px` | — |
| `font-title-1-leading` | `43px` | — |
| `font-title-2-leading` | `36px` | — |
| `font-title-3-leading` | `34px` | — |
| `font-headline-leading` | `31px` | — |
| `font-body-leading` | `31px` | — |
| `font-callout-leading` | `30px` | — |
| `font-subheadline-leading` | `30px` | — |
| `font-footnote-leading` | `26px` | — |
| `font-caption-1-leading` | `25px` | — |
| `font-caption-2-leading` | `24px` | — |

**type=ax1, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `54px` | — |
| `font-title-1-leading` | `48px` | — |
| `font-title-2-leading` | `43px` | — |
| `font-title-3-leading` | `40px` | — |
| `font-headline-leading` | `36px` | — |
| `font-body-leading` | `36px` | — |
| `font-callout-leading` | `34px` | — |
| `font-subheadline-leading` | `33px` | — |
| `font-footnote-leading` | `31px` | — |
| `font-caption-1-leading` | `30px` | — |
| `font-caption-2-leading` | `27px` | — |

**type=ax2, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `59px` | — |
| `font-title-1-leading` | `53px` | — |
| `font-title-2-leading` | `53px` | — |
| `font-title-3-leading` | `46px` | — |
| `font-headline-leading` | `42px` | — |
| `font-body-leading` | `42px` | — |
| `font-callout-leading` | `41px` | — |
| `font-subheadline-leading` | `39px` | — |
| `font-footnote-leading` | `35px` | — |
| `font-caption-1-leading` | `34px` | — |
| `font-caption-2-leading` | `32px` | — |

**type=ax3, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `63px` | — |
| `font-title-1-leading` | `59px` | — |
| `font-title-2-leading` | `54px` | — |
| `font-title-3-leading` | `53px` | — |
| `font-headline-leading` | `50px` | — |
| `font-body-leading` | `50px` | — |
| `font-callout-leading` | `48px` | — |
| `font-subheadline-leading` | `45px` | — |
| `font-footnote-leading` | `42px` | — |
| `font-caption-1-leading` | `41px` | — |
| `font-caption-2-leading` | `37px` | — |

**type=ax4, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `68px` | — |
| `font-title-1-leading` | `64px` | — |
| `font-title-2-leading` | `61px` | — |
| `font-title-3-leading` | `53px` | — |
| `font-headline-leading` | `58px` | — |
| `font-body-leading` | `58px` | — |
| `font-callout-leading` | `54px` | — |
| `font-subheadline-leading` | `52px` | — |
| `font-footnote-leading` | `48px` | — |
| `font-caption-1-leading` | `46px` | — |
| `font-caption-2-leading` | `43px` | — |

**type=ax5, leading=loose** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `72px` | — |
| `font-title-1-leading` | `70px` | — |
| `font-title-2-leading` | `68px` | — |
| `font-title-3-leading` | `67px` | — |
| `font-headline-leading` | `64px` | — |
| `font-body-leading` | `64px` | — |
| `font-callout-leading` | `62px` | — |
| `font-subheadline-leading` | `60px` | — |
| `font-footnote-leading` | `54px` | — |
| `font-caption-1-leading` | `53px` | — |
| `font-caption-2-leading` | `50px` | — |

**type=xsmall, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `36px` | — |
| `font-title-1-leading` | `29px` | — |
| `font-title-2-leading` | `21px` | — |
| `font-title-3-leading` | `20px` | — |
| `font-headline-leading` | `17px` | — |
| `font-body-leading` | `17px` | — |
| `font-callout-leading` | `16px` | — |
| `font-subheadline-leading` | `14px` | — |
| `font-footnote-leading` | `14px` | — |
| `font-caption-1-leading` | `11px` | — |
| `font-caption-2-leading` | `11px` | — |

**type=small, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `37px` | — |
| `font-title-1-leading` | `30px` | — |
| `font-title-2-leading` | `22px` | — |
| `font-title-3-leading` | `21px` | — |
| `font-headline-leading` | `18px` | — |
| `font-body-leading` | `18px` | — |
| `font-callout-leading` | `17px` | — |
| `font-subheadline-leading` | `16px` | — |
| `font-footnote-leading` | `14px` | — |
| `font-caption-1-leading` | `11px` | — |
| `font-caption-2-leading` | `11px` | — |

**type=medium, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `38px` | — |
| `font-title-1-leading` | `31px` | — |
| `font-title-2-leading` | `26px` | — |
| `font-title-3-leading` | `22px` | — |
| `font-headline-leading` | `19px` | — |
| `font-body-leading` | `19px` | — |
| `font-callout-leading` | `18px` | — |
| `font-subheadline-leading` | `17px` | — |
| `font-footnote-leading` | `14px` | — |
| `font-caption-1-leading` | `11px` | — |
| `font-caption-2-leading` | `11px` | — |

**type=large, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `39px` | — |
| `font-title-1-leading` | `32px` | — |
| `font-title-2-leading` | `26px` | — |
| `font-title-3-leading` | `23px` | — |
| `font-headline-leading` | `20px` | — |
| `font-body-leading` | `20px` | — |
| `font-callout-leading` | `19px` | — |
| `font-subheadline-leading` | `18px` | — |
| `font-footnote-leading` | `16px` | — |
| `font-caption-1-leading` | `14px` | — |
| `font-caption-2-leading` | `11px` | — |

**type=xlarge, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `41px` | — |
| `font-title-1-leading` | `34px` | — |
| `font-title-2-leading` | `28px` | — |
| `font-title-3-leading` | `26px` | — |
| `font-headline-leading` | `22px` | — |
| `font-body-leading` | `22px` | — |
| `font-callout-leading` | `21px` | — |
| `font-subheadline-leading` | `20px` | — |
| `font-footnote-leading` | `18px` | — |
| `font-caption-1-leading` | `17px` | — |
| `font-caption-2-leading` | `16px` | — |

**type=xxlarge, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `44px` | — |
| `font-title-1-leading` | `37px` | — |
| `font-title-2-leading` | `30px` | — |
| `font-title-3-leading` | `28px` | — |
| `font-headline-leading` | `24px` | — |
| `font-body-leading` | `24px` | — |
| `font-callout-leading` | `22px` | — |
| `font-subheadline-leading` | `22px` | — |
| `font-footnote-leading` | `20px` | — |
| `font-caption-1-leading` | `19px` | — |
| `font-caption-2-leading` | `18px` | — |

**type=xxxlarge, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `46px` | — |
| `font-title-1-leading` | `39px` | — |
| `font-title-2-leading` | `32px` | — |
| `font-title-3-leading` | `30px` | — |
| `font-headline-leading` | `27px` | — |
| `font-body-leading` | `27px` | — |
| `font-callout-leading` | `26px` | — |
| `font-subheadline-leading` | `26px` | — |
| `font-footnote-leading` | `22px` | — |
| `font-caption-1-leading` | `21px` | — |
| `font-caption-2-leading` | `20px` | — |

**type=ax1, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `50px` | — |
| `font-title-1-leading` | `44px` | — |
| `font-title-2-leading` | `39px` | — |
| `font-title-3-leading` | `36px` | — |
| `font-headline-leading` | `32px` | — |
| `font-body-leading` | `32px` | — |
| `font-callout-leading` | `30px` | — |
| `font-subheadline-leading` | `29px` | — |
| `font-footnote-leading` | `27px` | — |
| `font-caption-1-leading` | `26px` | — |
| `font-caption-2-leading` | `23px` | — |

**type=ax2, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `55px` | — |
| `font-title-1-leading` | `49px` | — |
| `font-title-2-leading` | `49px` | — |
| `font-title-3-leading` | `42px` | — |
| `font-headline-leading` | `38px` | — |
| `font-body-leading` | `38px` | — |
| `font-callout-leading` | `37px` | — |
| `font-subheadline-leading` | `35px` | — |
| `font-footnote-leading` | `31px` | — |
| `font-caption-1-leading` | `30px` | — |
| `font-caption-2-leading` | `28px` | — |

**type=ax3, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `59px` | — |
| `font-title-1-leading` | `55px` | — |
| `font-title-2-leading` | `50px` | — |
| `font-title-3-leading` | `49px` | — |
| `font-headline-leading` | `46px` | — |
| `font-body-leading` | `46px` | — |
| `font-callout-leading` | `44px` | — |
| `font-subheadline-leading` | `41px` | — |
| `font-footnote-leading` | `38px` | — |
| `font-caption-1-leading` | `37px` | — |
| `font-caption-2-leading` | `33px` | — |

**type=ax4, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `64px` | — |
| `font-title-1-leading` | `60px` | — |
| `font-title-2-leading` | `57px` | — |
| `font-title-3-leading` | `49px` | — |
| `font-headline-leading` | `54px` | — |
| `font-body-leading` | `54px` | — |
| `font-callout-leading` | `50px` | — |
| `font-subheadline-leading` | `48px` | — |
| `font-footnote-leading` | `44px` | — |
| `font-caption-1-leading` | `42px` | — |
| `font-caption-2-leading` | `39px` | — |

**type=ax5, leading=tight** — 11 declarations, 11 differ from the base

| Source token | Value | Base |
|---|---|---|
| `font-large-title-leading` | `68px` | — |
| `font-title-1-leading` | `66px` | — |
| `font-title-2-leading` | `64px` | — |
| `font-title-3-leading` | `63px` | — |
| `font-headline-leading` | `60px` | — |
| `font-body-leading` | `60px` | — |
| `font-callout-leading` | `58px` | — |
| `font-subheadline-leading` | `56px` | — |
| `font-footnote-leading` | `50px` | — |
| `font-caption-1-leading` | `49px` | — |
| `font-caption-2-leading` | `46px` | — |

### A.6 Platform control sizes (mini, small, large, xl; medium is the base)

| Source token | ios mini | ios small | ios large | ios xl | macos mini | macos small | macos large | macos xl |
|---|---|---|---|---|---|---|---|---|
| `control-arrow-button-font-size` | `11px` | `13px` | `13px` | `13px` | `11px` | `13px` | `13px` | `13px` |
| `control-button-padding-horizontal` | `7px` | `10px` | `16px` | `16px` | `7px` | `10px` | `16px` | `16px` |
| `control-button-radius` | `4px` | `5px` | `1000px` | `1000px` | `4px` | `5px` | `1000px` | `1000px` |
| `control-checkboxes-height-checkmark` | `7.55px` | `8.93px` | `11.3px` | `11.3px` | `7.55px` | `8.93px` | `11.3px` | `11.3px` |
| `control-checkboxes-radius` | `3.5px` | `4.5px` | `6.5px` | `6.5px` | `3.5px` | `4.5px` | `6.5px` | `6.5px` |
| `control-checkboxes-width` | `12px` | `14px` | `18px` | `18px` | `12px` | `14px` | `18px` | `18px` |
| `control-checkboxes-width-checkmark` | `7.78px` | `9.31px` | `11.72px` | `11.72px` | `7.78px` | `9.31px` | `11.72px` | `11.72px` |
| `control-color-well-height` | `16px` | `20px` | `28px` | `36px` | `16px` | `20px` | `28px` | `36px` |
| `control-color-well-width` | `32px` | `40px` | `56px` | `72px` | `32px` | `40px` | `56px` | `72px` |
| `control-combo-button-font-size-chevron` | `9px` | `10px` | `12.5px` | `13px` | `9px` | `10px` | `12.5px` | `13px` |
| `control-combo-button-inset` | `2px` | `2px` | `2px` | `3px` | `2px` | `2px` | `2px` | `3px` |
| `control-combo-button-radius-button` | `2.5px` | `3.5px` | `5.5px` | `6.5px` | `2.5px` | `3.5px` | `5.5px` | `6.5px` |
| `control-combo-button-text-inset-right` | `20px` | `24px` | `28px` | `34px` | `20px` | `24px` | `28px` | `34px` |
| `control-combo-button-width-button` | `16px` | `20px` | `24px` | `30px` | `16px` | `20px` | `24px` | `30px` |
| `control-cursor-height` | `14px` | `16px` | `18px` | `18px` | `14px` | `16px` | `18px` | `18px` |
| `control-dial-height-knob` | `4px` | `5px` | `6px` | `7px` | `4px` | `5px` | `6px` | `7px` |
| `control-dial-inset-knob` | `2px` | `2.5px` | `3px` | `3px` | `2px` | `2.5px` | `3px` | `3px` |
| `control-disclosure-font-size` | `10px` | `10px` | `13px` | `13px` | `10px` | `10px` | `13px` | `13px` |
| `control-disclosure-radius` | `4px` | `5px` | `1000px` | `1000px` | `4px` | `5px` | `1000px` | `1000px` |
| `control-fields-font-size-search-glyph` | `11px` | `13px` | `13px` | `13px` | `11px` | `13px` | `13px` | `13px` |
| `control-fields-inset-left` | `6px` | `6px` | `8px` | `10px` | `6px` | `6px` | `8px` | `10px` |
| `control-fields-inset-right` | `6px` | `6px` | `8px` | `10px` | `6px` | `6px` | `8px` | `10px` |
| `control-fields-leading-search-glyph` | `13px` | `15px` | `15px` | `15px` | `13px` | `15px` | `15px` | `15px` |
| `control-global-font-size` | `10px` | `11px` | `13px` | `13px` | `10px` | `11px` | `13px` | `13px` |
| `control-global-height` | `16px` | `20px` | `28px` | `36px` | `16px` | `20px` | `28px` | `36px` |
| `control-global-radius` | `4px` | `5px` | `7px` | `9px` | `4px` | `5px` | `7px` | `9px` |
| `control-menu-font-size` | `10px` | `11px` | `13px` | `13px` | `10px` | `11px` | `13px` | `13px` |
| `control-menu-font-size-symbol` | `11px` | `11px` | `13px` | `13px` | `11px` | `11px` | `13px` | `13px` |
| `control-menu-height` | `19px` | `22px` | `24px` | `24px` | `19px` | `22px` | `24px` | `24px` |
| `control-menu-inset-bottom-header` | `2px` | `3px` | `4px` | `4px` | `2px` | `3px` | `4px` | `4px` |
| `control-menu-inset-left-header` | `14px` | `18px` | `20px` | `20px` | `14px` | `18px` | `20px` | `20px` |
| `control-menu-inset-top-header` | `3px` | `4px` | `5px` | `5px` | `3px` | `4px` | `5px` | `5px` |
| `control-menu-width-symbol` | `6px` | `10px` | `12px` | `12px` | `6px` | `10px` | `12px` | `12px` |
| `control-popup-font-size-chevron` | `10px` | `11px` | `13px` | `13px` | `10px` | `11px` | `13px` | `13px` |
| `control-popup-inset-left` | `7px` | `10px` | `14px` | `18px` | `7px` | `10px` | `14px` | `18px` |
| `control-radio-button-height-dash` | `1.7px` | `2px` | `2px` | `2px` | `1.7px` | `2px` | `2px` | `2px` |
| `control-radio-button-spacing` | `3px` | `3px` | `5px` | `7px` | `3px` | `3px` | `5px` | `7px` |
| `control-radio-button-width` | `12px` | `14px` | `18px` | `18px` | `12px` | `14px` | `18px` | `18px` |
| `control-radio-button-width-dash` | `5.5px` | `6.5px` | `8px` | `8px` | `5.5px` | `6.5px` | `8px` | `8px` |
| `control-radio-button-width-dot` | `4px` | `4.8px` | `5px` | `5px` | `4px` | `4.8px` | `5px` | `5px` |
| `control-segmented-control-height-separator` | `10px` | `12px` | `18px` | `20px` | `10px` | `12px` | `18px` | `20px` |
| `control-segmented-control-margins` | `6px` | `8px` | `12px` | `14px` | `6px` | `8px` | `12px` | `14px` |
| `control-slider-knob-non-ticked-slider-height` | `12px` | `14px` | `20px` | `20px` | `12px` | `14px` | `20px` | `20px` |
| `control-slider-knob-non-ticked-slider-height-clicked` | `15px` | `18px` | `25px` | `25px` | `15px` | `18px` | `25px` | `25px` |
| `control-slider-knob-non-ticked-slider-inset` | `2px` | `1px` | `-2px` | `-2px` | `2px` | `1px` | `-2px` | `-2px` |
| `control-slider-knob-non-ticked-slider-width` | `16px` | `18px` | `24px` | `24px` | `16px` | `18px` | `24px` | `24px` |
| `control-slider-knob-non-ticked-slider-width-clicked` | `20px` | `23px` | `30px` | `30px` | `20px` | `23px` | `30px` | `30px` |
| `control-slider-knob-ticked-slider-height` | `16px` | `18px` | `20px` | `20px` | `16px` | `18px` | `20px` | `20px` |
| `control-slider-knob-ticked-slider-height-clicked` | `20px` | `23px` | `25px` | `25px` | `20px` | `23px` | `25px` | `25px` |
| `control-slider-knob-ticked-slider-width` | `8px` | `10px` | `24px` | `24px` | `8px` | `10px` | `24px` | `24px` |
| `control-slider-knob-ticked-slider-width-clicked` | `10px` | `13px` | `30px` | `30px` | `10px` | `13px` | `30px` | `30px` |
| `control-slider-track-inset-horizontal` | `1px` | `1px` | `0px` | `0px` | `1px` | `1px` | `0px` | `0px` |
| `control-slider-track-inset-vertical` | `1px` | `1px` | `0px` | `0px` | `1px` | `1px` | `0px` | `0px` |
| `control-slider-track-tick-spacing` | `2px` | `2px` | `3px` | `3px` | `2px` | `2px` | `3px` | `3px` |
| `control-stepper-font-size` | `8px` | `9px` | `12px` | `12px` | `8px` | `9px` | `12px` | `12px` |
| `control-stepper-radius` | `4px` | `5px` | `7px` | `9px` | `4px` | `5px` | `7px` | `9px` |
| `control-stepper-width` | `13px` | `17px` | `23px` | `30px` | `13px` | `17px` | `23px` | `30px` |
| `control-stepper-width-separator` | `9px` | `11px` | `15px` | `20px` | `9px` | `11px` | `15px` | `20px` |
| `control-toggle-switch-knob-clicked-height` | `20px` | `26px` | `37px` | `46px` | `20px` | `26px` | `37px` | `46px` |
| `control-toggle-switch-knob-clicked-width` | `33px` | `40px` | `59px` | `73px` | `33px` | `40px` | `59px` | `73px` |
| `control-toggle-switch-knob-height` | `13px` | `16px` | `24px` | `30px` | `13px` | `16px` | `24px` | `30px` |
| `control-toggle-switch-knob-width` | `21px` | `26px` | `38px` | `47px` | `21px` | `26px` | `38px` | `47px` |
| `control-toggle-switch-track-height` | `16px` | `20px` | `28px` | `36px` | `16px` | `20px` | `28px` | `36px` |
| `control-toggle-switch-track-width` | `36px` | `44px` | `64px` | `80px` | `36px` | `44px` | `64px` | `80px` |

