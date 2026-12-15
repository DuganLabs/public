# Coming-soon → BaseNative token map

Source of truth for basenative T7 (brief F5). T8 (coming-soon consumes BaseNative tokens and components) should read this map and `src/token-map.js` rather than invent names.

Rules:

- One token system: map onto existing BaseNative roles for color, spacing, radius, shadow/elevation, z-index (`--layer-*`), type, and size. Do not add a parallel coming-soon token sheet.
- Read `--color-*` / `--spacing-*` roles, never `--palette-*` steps.
- --bn-* is retired. The one token sheet uses category-first names (--color-*, --spacing-*, --size-*, --font-*, --shadow-*, --layer-*, --motion-*, --material-*, --palette-*, --number-*). Do not add --bn-* aliases in tokens.css, in @basenative/theme, or in the libs/basenative page stylesheet (src/styles.js). The one leftover is tokensCss() in libs/basenative/src/tokens.js, which still emits a --bn-* tier (ADR 0008 P2); nothing renders it, and T8 renames or drops it. The theme package bridges a theme onto those same roles (the CTI+ bridge in bridge.css); it is not a --bn-* ladder, and tokens-legacy.css is gone. Apps still pinned to BaseNative 2.x may declare --bn-* locally until they move to 3.x.
- Keep the BaseNative sheet accent at `--color-tint` `#e8920a` (BaseNative amber, not generic Apple blue). Per-site coming-soon accents override those same roles at runtime from `brand.primary`.
- No “skittles” palette: one brand accent plus semantic success/danger. `--ok` and `--err` already follow that.
- Drift is listed, not silently rounded. Visual language does not change in T7; T8 decides what to adopt.

## Color roles

| Coming-soon | BaseNative role | Light (coming-soon → sheet) | Dark (coming-soon → sheet) | Match | Notes |
|---|---|---|---|---|---|
| `--bg` | `--color-background` | #fbfbfa → #ffffff | #0b0c0e → #000000 | drift | Coming-soon is a warm off-white / near-black; the BaseNative sheet is pure white / black. Same as brand.js SURFACE_LIGHT / SURFACE_DARK. |
| `--surface` | `--color-background-grouped-2` | #ffffff → #ffffff | #131418 → #1c1c1e | drift | Light matches. Dark: coming-soon #131418 vs BaseNative grouped card #1c1c1e (one of the three dark surfaces the audit recorded). Same as brand.js CARD_LIGHT / CARD_DARK. Legacy alias: --color-surface → --color-background, which is the page, not the card; use the grouped-2 role. |
| `--fg` | `--color-text-label` | #0b0c0e → #000000 | #f3f4f6 → #ffffff | drift | Near-black / near-white vs pure black / white. Legacy alias: --color-text. |
| `--muted` | `--color-text-label-2` | #565a63 → #545458 | #a3a7b0 → #d1d1d6 | drift | Light is close. Dark coming-soon is noticeably dimmer than the BaseNative secondary label. Legacy alias: --color-text-muted. |
| `--faint` | `--color-text-label-3` | #656972 → #5c5c61 | #9499a3 → #aeaeb2 | drift | Used for placeholders as well; --color-text-label-placeholder is the dedicated placeholder role (alpha grey) but coming-soon shares one solid color. |
| `--line` | `--color-border-separator` | rgba(12,14,18,.1) → rgb(60 60 67 / 0.29) | rgba(255,255,255,.09) → rgb(84 84 88 / 0.6) | drift | Same role (separator), much lower alpha on the coming-soon side. Legacy alias: --color-border. |
| `--line-strong` | `--color-border-separator-opaque` | rgba(12,14,18,.22) → #76767d | rgba(255,255,255,.22) → #8e8e93 | drift | Coming-soon keeps a translucent strong line; the BaseNative role is an opaque separator. Legacy alias: --color-border-strong. |
| `--control-border` | `--color-border-separator-opaque` | #71757f → #76767d | #8b909b → #8e8e93 | drift | Closest opaque border role. Light and dark are both a few steps off. Shares the role with --line-strong; values differ, listed as drift. |
| `--accent` | `--color-tint` | #1d1d1f → #e8920a | #1d1d1f → #e8920a | brand | styles.js fallback is neutral #1d1d1f; render.js overwrites both modes from brand.primary / deriveTheme (basenative.com uses #f5c518). The BaseNative sheet tint stays #e8920a (its own amber, not generic Apple blue). T8 must override --color-tint from the site brand, not change the sheet default. |
| `--accent-ink` | `--color-text-on-tint` | #ffffff → #0c0b09 | #ffffff → #0c0b09 | brand | Sheet default ink is near-black for the amber fill. Coming-soon fallback ink is white for the dark fallback fill; deriveTheme picks white or #0c0c0e per fill contrast. T8 overrides --color-text-on-tint from inkFor(fill). |
| `--accent-strong` | `--color-tint-strong` | #1d1d1f → #8f5804 | #1d1d1f → #ffb340 | brand | Sheet uses a darker (light) / lighter (dark) tint so text meets 4.5:1. Coming-soon deriveTheme does the same per site (accentStrong / accentDark). T8 overrides --color-tint-strong from that theme. Never paint text with --color-tint. |
| `--accent-soft` | `--color-tint-fill` | rgba(29,29,31,.08) → rgb(232 146 10 / 0.12) | rgba(29,29,31,.08) → rgb(255 159 10 / 0.18) | brand | styles.js fallback is 8% of the fallback accent; render.js sets 10% of accentStrong (light) and 16% of accentStrongDark (dark). T8 overrides --color-tint-fill from the site theme. |
| `--ok` | `--color-success-strong` | #11743f → #1c7230 | #5bd08f → #30d158 | drift | Same role; coming-soon is a bit greener/brighter in both modes. |
| `--err` | `--color-danger-strong` | #b4231b → #c80013 | #ff8a80 → #ff6961 | drift | Same role; coming-soon light is slightly browner, dark is slightly paler. Fills would use --color-danger-solid, which coming-soon does not have. |
| `--glow-a` | — | rgba(accent, 0.13) → — | rgba(accentDark, 0.18) → — | unmapped | Brand atmosphere, not a system color role. No --color-* counterpart. T8 must not invent a glow token; keep these as local derived values or drop them. |
| `--glow-b` | — | rgba(accent, 0.07) → — | rgba(accentDark, 0.08) → — | unmapped | Same as --glow-a. Warren’s bar is at most one subtle backdrop glow; T8 decides whether to keep a single stop. |

## Spacing roles

Coming-soon has no named spacing tokens; it uses literals. The sheet scale is `--spacing-1` 0.25rem, `-2` 0.5, `-3` 0.75, `-4` 1, `-5` 1.25, `-6` 1.5, `-7` 2, `-8` 2.5, `-12` 3, `-20` 5rem, plus `--spacing-0`, `--spacing-margin` (1rem), `--spacing-margin-wide` (1.25rem), and `--spacing-safe-*`. There is no `--spacing-16` or `--spacing-half` on the sheet.

| Coming-soon literal | BaseNative role | Sheet value | Match | Notes |
|---|---|---|---|---|
| `0` | `--spacing-0` | 0 | exact | — |
| `4px` | `--spacing-1` | 0.25rem | exact | 4px = 0.25rem. |
| `8px` | `--spacing-2` | 0.5rem | exact | 8px = 0.5rem. |
| `12px` | `--spacing-3` | 0.75rem | exact | 12px = 0.75rem. |
| `16px` | `--spacing-4` | 1rem | exact | 16px = 1rem. Also the default page gutter (--spacing-margin). |
| `20px` | `--spacing-5` | 1.25rem | exact | 20px = 1.25rem. Also --spacing-margin-wide. |
| `24px` | `--spacing-6` | 1.5rem | exact | 24px = 1.5rem. Used as the default .wrap gutter, which is wider than --spacing-margin (1rem). Gutter use is drift against the page-margin roles. |
| `32px` | `--spacing-7` | 2rem | exact | 32px = 2rem. |
| `40px` | `--spacing-8` | 2.5rem | exact | 40px = 2.5rem. Also the 768px .wrap gutter; BN wide gutter is 1.25rem, so that use is drift. |
| `48px` | `--spacing-12` | 3rem | exact | 48px = 3rem. There is no --spacing-9…11. |
| `0.25rem` | `--spacing-1` | 0.25rem | exact | — |
| `0.5rem` | `--spacing-2` | 0.5rem | exact | — |
| `0.75rem` | `--spacing-3` | 0.75rem | exact | — |
| `1rem` | `--spacing-4` | 1rem | exact | — |
| `1.25rem` | `--spacing-5` | 1.25rem | exact | — |
| `1.5rem` | `--spacing-6` | 1.5rem | exact | — |
| `2rem` | `--spacing-7` | 2rem | exact | — |
| `2.5rem` | `--spacing-8` | 2.5rem | exact | — |
| `3rem` | `--spacing-12` | 3rem | exact | — |
| `env(safe-area-inset-*)` | `--spacing-safe-top/--right/--bottom/--left` | env(safe-area-inset-*, 0px) | drift | Coming-soon often does max(24px, env(...)); T8 should add the safe-area token to --spacing-margin or --spacing-6 rather than invent a gutter token. |
| `2px` | — | — | drift | Off scale (below --spacing-1). DESIGN.md mentions --spacing-half (0.125rem) but that token is not on the sheet. Do not invent it. Used for outline-offset and tight shadows. |
| `3px` | — | — | drift | Off scale. Used for outline-offset and underline-offset. |
| `6px` | — | — | drift | Off scale; between --spacing-1 (4px) and --spacing-2 (8px). |
| `10px` | — | — | drift | Off scale; between --spacing-2 (8px) and --spacing-3 (12px). |
| `14px` | — | — | drift | Off scale; between --spacing-3 (12px) and --spacing-4 (16px). Also the --radius value. |
| `18px` | — | — | drift | Off scale; between --spacing-4 (16px) and --spacing-5 (20px). |
| `22px` | — | — | drift | Off scale; between --spacing-5 (20px) and --spacing-6 (24px). |
| `28px` | — | — | drift | Off scale; between --spacing-6 (24px) and --spacing-7 (32px). Mark size, not a spacing step. |
| `36px` | — | — | drift | Off scale; between --spacing-7 (32px) and --spacing-8 (40px). |
| `56px` | — | — | drift | Off scale; between --spacing-8 (2.5rem) and --spacing-12 (3rem) is 40–48px; 56px sits above --spacing-12? 56px=3.5rem, between --spacing-12 (3rem) and --spacing-20 (5rem). No --spacing-16 (4rem) exists on the sheet despite DESIGN.md. |
| `64px` | — | — | drift | 4rem. DESIGN.md lists --spacing-16 4rem, but the token is not in tokens.css or spacing.json. Do not invent it. Nearest real steps: --spacing-12 (3rem) and --spacing-20 (5rem). |
| `72px` | — | — | drift | 4.5rem. Off scale (nav min-height). |
| `88px` | — | — | drift | 5.5rem. Off scale; above --spacing-20 (5rem). |
| `96px` | — | — | drift | 6rem. Off scale. |
| `1.75rem` | — | — | drift | Off scale; between --spacing-6 (1.5rem) and --spacing-7 (2rem). |
| `2.25rem` | `--size-control-sm` | 2.25rem | exact | Used as a type size (h1 clamp min) more than a gap. Size token, not spacing. |
| `2.75rem` | `--size-target-min` | 2.75rem | exact | 44px target. Size token, not spacing. |
| `3.25rem` | `--size-control-lg` | 3.25rem | exact | Size token, not spacing. |

## Radius, shadow, size, layer, type

| Coming-soon | BaseNative role | Coming-soon value | Sheet value | Match | Notes |
|---|---|---|---|---|---|
| `--radius` | `--size-radius-container` | 14px | 1rem | drift | 2px below the container/card radius (16px). Many radii in the sheet are still literals (8px, 10px, 11px, 12px, 20px, 22px, 999px); map 999px to --size-radius-pill and the mid values to --size-radius-md (0.625rem) or --size-radius-lg (0.75rem, deprecated, value kept). |
| `--shadow` | `--shadow-raised` | 0 1px 2px rgba(12,14,18,.04), 0 8px 24px -12px rgba(12,14,18,.12) | 0 8px 24px rgb(0 0 0 / 0.08) | drift | Same elevation role (cards). Coming-soon stacks a hairline and a tighter/lighter spread; BaseNative is a single raised shadow (dark: 0 8px 24px rgb(0 0 0 / 0.35)). .panel and .card use a heavier local shadow; map those to --shadow-float (0 12px 32px) and list the remainder as drift. One shadow token system: do not keep a parallel --shadow in coming-soon once T8 lands. |
| `min-height:44px` | `--size-target-min` | 44px | 2.75rem | exact | Also --size-control (2.75rem) for control height. Already met on interactive elements. |
| `border-width:1px` | `--size-border` | 1px | 1px | exact | Hairline 0.5px is --size-hairline; focus outline 2px is --size-border-thick / --shadow-focus-ring. |
| `z-index:100 (.skip)` | `--layer-modal` | 100 | 40 | drift | Skip link must sit above chrome. The sheet’s top layer is --layer-modal (40), then --layer-overlay (20), --layer-chrome (10), --layer-raised (1). Off-scale 100 is drift; T8 should use --layer-modal rather than invent a layer. |
| `font-family (body)` | `--font-family-text` | -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif | -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', system-ui, sans-serif | drift | Same SF Pro Text stack intent; coming-soon adds Inter, Segoe UI, Roboto and Arial. Marketing H1 maps to --font-display-* (clamp is close: coming-soon 2.25rem / 1.4rem + 4vw / 4.25rem vs sheet 2.25rem / 1.25rem + 3vw / 4rem). Body is 1rem / 1.5 vs --font-body-size 1.0625rem (or --font-callout-size 1rem) and --font-leading-normal 1.5. 0.9375rem → --font-subheadline-size; 0.875rem is off-ramp (between subheadline and footnote 0.8125rem); 0.8125rem → --font-footnote-size; 0.75rem → --font-caption-1-size; 0.6875rem → --font-caption-2-size. |

## Retired `--bn-*` aliases

These were declared in `styles.js` and never read. T7 removes them.

| Removed alias | Pointed at | Maps to |
|---|---|---|
| `--bn-bg` | `--bg` | `--color-background` |
| `--bn-surface` | `--surface` | `--color-background-grouped-2` |
| `--bn-fg` | `--fg` | `--color-text-label` |
| `--bn-muted` | `--muted` | `--color-text-label-2` |
| `--bn-accent` | `--accent` | `--color-tint` |
| `--bn-accent-ink` | `--accent-ink` | `--color-text-on-tint` |
| `--bn-border` | `--control-border` | `--color-border-separator-opaque` |

## Drift summary

- Color: 16 of 16 rows are drift, brand overrides, or unmapped (glows).
- Surfaces: three dark page/card values remain in the wild (coming-soon `#0b0c0e` / `#131418`, BaseNative `#000000` / `#1c1c1e`). T8 should pick the sheet roles and accept the visual delta or document a tolerated override — T7 does not change paint.
- Accents are brand overrides, not sheet bugs.
- `--glow-a` and `--glow-b` have no `--color-*` role.
- Spacing: several literals (2, 3, 6, 10, 14, 18, 22, 28, 36, 56, 64, 72, 88, 96px and 1.75rem) are off the sheet scale. Page gutters (24px / 40px) are wider than `--spacing-margin` / `--spacing-margin-wide`.
- `--radius` is 14px vs `--size-radius-container` 16px; `--shadow` formulas differ; skip-link `z-index: 100` is above `--layer-modal` (40).
