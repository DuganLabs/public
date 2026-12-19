# BaseNative design-system knowledge base

This folder is the in-repo source of truth for how BaseNative looks and feels. It distils
everything published in **`@basenative/platform@2.1.0`** (Apple iOS/iPadOS 27 and macOS 27 kit
tokens plus 52 semantic-HTML kit controls) and **`@basenative/ios@2.3.2`** (the iOS foundation
tokens, Liquid Glass materials, spring motion, and the foldable Duo posture standard) into docs
that any agent can read and follow without installing either package.

The owner wants BaseNative to look basically like iOS. That iOS look is the foundation of
BaseNative's styles, tokens, and design system. Everything here serves that goal.

## Quick index

| File | What it holds | Read it when |
|---|---|---|
| [`README.md`](README.md) | This entry point: rules, ADR tie-ins, provenance | Starting any UI work |
| [`tokens.md`](tokens.md) | Human-readable token catalog: colour roles, type scale, spacing, radii, glass/materials, hairlines, motion, targets, domain accents, contrast and ring rules, canonical name mapping, and a full appendix of every token value | Choosing or checking a token |
| [`tokens.json`](tokens.json) | Machine-readable catalog: every declaration from both packages' token sheets, keyed by platform / scheme / contrast / axis context, plus the platform kit extract (`data/tokens.json`) and the iOS token data and provenance maps | Generating CSS, diffing, or auditing values |
| [`ios-posture.md`](ios-posture.md) | The iOS visual language: surface hierarchy, grouped and inset-grouped lists, navigation bars, sheets, tinting, vibrancy and glass, type and spacing rhythm, dark mode, and the fold posture | Laying out a screen or styling a surface |
| [`components-and-behaviors.md`](components-and-behaviors.md) | Every kit control: anatomy, host element, ARIA, CSS metrics, variants and states, keyboard behaviour, platform detection, WCAG contrast derivation, and the open verification list | Building or reviewing a control |
| [`modern-web-guidance.md`](modern-web-guidance.md) | Baseline-friendly modern web practice used to implement the above: semantic HTML, native `<dialog>`/`popover`, `@layer`, custom properties, container queries, `:has()`, `color-mix()`/`light-dark()`, reduced motion, 44px targets, no framework bloat | Writing the HTML/CSS/JS |

## How an agent uses this knowledge base

1. Start here. Confirm the iOS foundation rules below and the ADR 0011 / 0012 constraints.
2. Pick tokens by **role**, using the canonical unprefixed names in [`tokens.md`](tokens.md)
   (`--color-*`, `--font-*`, `--spacing-*`, `--size-*`, `--material-*`, `--motion-*`). Never
   hard-code a colour, size, or radius in an app stylesheet.
3. Use the iOS layout language in [`ios-posture.md`](ios-posture.md) for structure: grouped
   backgrounds, inset lists, translucent bars, sheets, and the tint for actions.
4. Build controls from the anatomy in [`components-and-behaviors.md`](components-and-behaviors.md),
   reusing the existing BaseNative component in the repo before writing anything new.
5. Implement with the patterns in [`modern-web-guidance.md`](modern-web-guidance.md).
6. Verify: WCAG 2.2 AA contrast, 44px targets, visible focus, light/dark, increased contrast,
   reduced motion, and screenshots at phone and desktop widths in both colour schemes.

## iOS-inspired visual foundation rules

1. **System typography.** Use the platform system font stack (`-apple-system, BlinkMacSystemFont,
   "SF Pro Text"/"SF Pro Display"`, then `system-ui`). Set type with the eleven Dynamic Type text
   styles (Large Title to Caption 2), each with its own size, leading, weight, and tracking. Body is
   17pt (1.0625rem). Type is set in `rem` so browser text-size settings scale it.
2. **Semantic colour roles, not raw colours.** Labels (primary, secondary, tertiary, quaternary,
   placeholder), backgrounds (plain and grouped, each primary/secondary/tertiary), fills (four
   translucency steps), separators (translucent and opaque), and one tint for interactive
   elements. Every role has a light and a dark value.
3. **Surface hierarchy.** Content sits on layered surfaces: a grouped background behind white (light)
   or elevated grey (dark) cards and inset lists. Depth comes from surface steps, hairlines, and
   materials, not from heavy borders or drop shadows.
4. **Hairlines.** Separators are 0.5px (`--size-hairline`) and translucent by default.
5. **Materials and Liquid Glass.** Bars, sheets, popovers, and floating controls use translucent
   materials (ultra-thin, thin, regular, thick) with backdrop blur and saturation, an edge highlight,
   and a soft shadow. Text on materials uses the label roles.
6. **Tint.** Interactive text, selected states, and prominent controls take the tint. In BaseNative
   the tint is the domain brand colour (see domain accents in `tokens.md`), not Apple blue.
7. **Continuous, generous corners.** Controls and cards use rounded corners from the radius scale;
   buttons and segmented controls are capsules; sheets and share sheets have large top radii.
8. **44pt touch targets.** Interactive elements are at least 44×44 CSS px (`--size-target-min:
   2.75rem`). Smaller visual controls get an expanded hit area.
9. **Spring motion.** Transitions use the iOS spring presets (spring 550ms, bouncy 700ms, stiff
   380ms, fade 250ms) and collapse under `prefers-reduced-motion: reduce`.
10. **Safe areas and margins.** Respect `env(safe-area-inset-*)`; use 16pt (1rem) standard margins,
    20pt on wider layouts.
11. **Light and dark are equals.** Every surface, label, and tint is defined for both schemes, and
    increased contrast raises label contrast and removes translucency.
12. **No Apple assets.** No SF Symbols files, SF Pro files, or Apple artwork are shipped. Icon slots
    use a glyph or a monogram; the font stack falls back to the system UI font.

## Relationship to the repo and ADRs

- **Canonical token names.** Per `basenative/T13` (PR #430) and `libs/basenative/TOKEN-MAP.md`,
  `--bn-*` is retired. The packages' prefixes (`--bn-ios-*`, `--bn-plat-*`) are recorded in this
  knowledge base as **source names only**. New CSS uses the canonical category-first names
  (`--color-*`, `--font-*`, `--spacing-*`, `--size-*`, `--material-*`, `--motion-*`, `--shadow-*`,
  `--layer-*`). The mapping is in [`tokens.md`](tokens.md#canonical-token-mapping). The repo token
  sheet is `apps/basenative-framework/workspace/packages/components/src/tokens.css`.
- **ADR 0011 — 100% BaseNative unification and zero custom UI.** All 11 domains (`basenative`,
  `boxsized`, `duganlabs`, `greenput`, `hipowerinc`, `pendingbusiness`, `t4bs`, `theduganhouse`,
  `visitnorthwood`, `warrendugan`, `warrenmd`), including `www`, `private.*`, and subdomains, render
  from one brand config per domain and BaseNative tokens and components only. This knowledge base
  supplies the iOS-derived visual rules, token roles, and control anatomy those migrations use.
  See [`../adr/0011-basenative-unification-zero-custom-ui.md`](../adr/0011-basenative-unification-zero-custom-ui.md).
- **ADR 0012 — BaseNative builder and GreenPut multi-tenant generator.** GreenPut business sites
  are declarative `SiteManifest`s rendered by `@basenative/builder` from registered BaseNative
  composites and the five page templates, with no raw HTML/CSS escape hatches and no new
  `apps/<business>` folders. Builder output must follow the iOS foundation rules and tokens here.
  See [`../adr/0012-basenative-builder-greenput-multitenant.md`](../adr/0012-basenative-builder-greenput-multitenant.md).
- **Brand derivation.** Domain colours come from `deriveTheme()` in `libs/basenative/src/brand.js`:
  WCAG 2.2 AA pairs, the OKLCH ±5° hue gate, a 3:1 fill floor, and the 1px ring for light fills.

## Provenance

| Source | Version | Licence | What was distilled |
|---|---|---|---|
| `@basenative/ios` | 2.3.2 | Apache-2.0 | `src/tokens.js`, `src/tokens.css`, `src/css.js`, `src/posture.js`, `src/index.js`, `README.md`, `types/*` |
| `@basenative/platform` | 2.1.0 | Apache-2.0 | `data/tokens.json`, `src/tokens.css`, `src/tokens.js`, `src/kit.js`, `src/emit.js`, `src/css.js`, `src/components.css`, `src/components.js`, `src/behavior.js`, `src/contrast.js`, `src/platform.js`, `src/verify.js`, `src/html.js`, `src/ids.js`, `src/catalog.js`, `src/catalog.css`, `catalog/server.js`, `README.md`, `types/*` |

- `@basenative/ios` is an original implementation informed by Apple's published design
  specifications. Its `PROVENANCE` map marks each group as `documented` or `estimate` (see
  [`ios-posture.md`](ios-posture.md#provenance)).
- `@basenative/platform` values were extracted from the iOS/iPadOS 27 and macOS 27 Figma kits
  (read-only, 2026-10-21). Its `PROVENANCE` marks colour, typography, dimensions, control sizes,
  Liquid Glass, and materials as `kit`; Liquid Glass blur as `mapped`; material blur as `unread`;
  increased contrast as `derived`; motion as `absent`; shadows as `per-component`.
- `tokens.json` was generated from the two token sheets and data files. All 268 iOS declarations
  and all 2,962 platform declarations are preserved verbatim, in source order.
- Both packages are planned for unpublishing from npm **only after** this knowledge base is
  complete and merged to `main`. Do not unpublish before then.

## Known limits carried over from the sources

The platform package lists ten items its kit screenshots could not settle (pixel fit of dense
pages, macOS pressed fills, macOS selected segment fill, iOS switch size, material blur radii,
macOS Title 2 Emphasized family, corner smoothing, motion, increased contrast, symbols). They are
reproduced in [`components-and-behaviors.md`](components-and-behaviors.md#open-verification-items).
