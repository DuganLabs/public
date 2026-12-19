# iOS visual language and posture

Distilled from `@basenative/ios@2.3.2` (`src/posture.js`, `src/tokens.css`, `src/tokens.js`,
`src/css.js`, `README.md`, `types/*`) and the iOS parts of `@basenative/platform@2.1.0`. Token values
are quoted with their **source names**; use the canonical names from
[`tokens.md`](tokens.md#canonical-token-mapping) in new CSS.

The owner wants BaseNative to look basically like iOS. This guide describes that look so any agent
can reproduce it.

## 1. The posture in one paragraph

An iOS screen is calm, layered, and legible. Type is the system font at Dynamic Type sizes. Text uses
a small set of label roles. Content sits on layered neutral surfaces, grouped into rounded inset
sections separated by hairlines. Chrome (navigation bars, tab bars, toolbars, sheets) floats above
content as translucent material. One tint colour marks what is interactive. Corners are rounded and
generous, touch targets are at least 44pt, and motion is spring-like and quick. Light and dark are
equal citizens.

## 2. Surface hierarchy

Two parallel background families exist, each with three levels.

| Level | Plain family (source) | Light | Dark | Grouped family (source) | Light | Dark | Canonical role |
|---|---|---|---|---|---|---|---|
| Primary | `color-bg` | `#ffffff` | `#000000` | `color-bg-grouped` | `#f2f2f7` | `#000000` | `--color-background` / `--color-background-grouped` |
| Secondary | `color-bg-secondary` | `#f2f2f7` | `#1c1c1e` | `color-bg-grouped-secondary` | `#ffffff` | `#1c1c1e` | `--color-background-2` / `--color-background-grouped-2` |
| Tertiary | `color-bg-tertiary` | `#ffffff` | `#2c2c2e` | `color-bg-grouped-tertiary` | `#f2f2f7` | `#2c2c2e` | `--color-background-3` / `--color-background-grouped-3` |

Rules:

- **Plain** backgrounds are for full-bleed content: articles, detail views, media.
- **Grouped** backgrounds are for settings-style and list-heavy screens: the page is the grouped
  grey, and each group is a card in the grouped-secondary colour.
- In dark mode, elevation is shown by **lighter greys**, not shadows: `#000000` → `#1c1c1e` →
  `#2c2c2e`. The platform kit also carries `-elevated` variants of the iOS backgrounds for sheets
  and popovers presented over content (see `tokens.md` appendix A.2.1).
- Nesting goes one level up per layer: a control inside a grouped card uses the tertiary level.

## 3. Grouped and inset-grouped layouts

- Page background: grouped primary. Sections: grouped secondary, radius about 10px (the platform
  list rule uses `border-radius: 10px` with `overflow: hidden` for `data-grouped="true"`).
- Section inset from the screen edge: the standard margin, 1rem (16pt); 1.25rem (20pt) on wide
  layouts.
- Rows: minimum height 52px, horizontal padding 16px, 12px gap between title and detail (platform
  `bn-list-row`). Title in the primary label; trailing detail in the secondary label.
- Row separators are hairlines (0.5px; the platform kit rule uses a 1px translucent separator)
  inset to align with the row text, and the last row in a group has no separator.
- Section headers and footers use Footnote or Caption styles in the secondary label colour.
- A destructive swipe action is shown in the platform list as an inset blue action strip
  (`data-swipe="true"`); destructive actions otherwise use the red accent.

## 4. Navigation bars, tab bars, and toolbars

- **Navigation bar.** A translucent bar at the top of the screen. Large titles use Large Title
  (34pt regular, display face) and collapse to a centred Headline/Body title when scrolled. Bar
  buttons and back links use the tint.
- **Scroll-edge effect.** Content scrolling under a bar fades over `--bn-ios-scroll-edge` (1.25rem)
  with `--bn-ios-scroll-edge-fade` (`linear-gradient(to bottom, <background>, transparent)`); the
  platform kit gives `--bn-plat-scroll-edge-blur: 10px`.
- **Tab bar.** Bottom bar, 49px minimum height with 16px side padding (platform `bn-tab-bar`). Tabs
  stack a glyph over a Caption 2 label, spread with `space-around`. Inactive tabs use the secondary
  label; the current tab (`aria-current="page"`) uses the tab-bar selection colour (the tint) and
  semibold weight. Pad the bottom with `env(safe-area-inset-bottom)`.
- **Toolbars** share the 49px bar metrics and use `role="toolbar"` with arrow-key movement.
- **Sidebar** (iPad/macOS): minimum width 220px, 8px padding, inactive background from the sidebar
  tokens; items have 6px radius; the current item takes the active sidebar background.
- Bars sit in `--layer-chrome`; overlays in `--layer-overlay`; modals in `--layer-modal`.

## 5. Sheets, alerts, and popovers

- **Sheet.** Presented from the bottom as a native `<dialog>`. Top corners use the sheet top radius
  (38px token default), bottom corners 58px. A grabber (60×4px, tertiary fill) sits centred at the
  top. Body padding 12–16px.
- **Alert.** `<dialog role="alertdialog">`, 300px wide, 14px padding, 34px radius, frosted medium
  material, shadow `0 8px 48px #00000040`. Title semibold Body; message Body; actions are 48px
  capsules on `rgba(255, 255, 255, 0.6)`, semibold, tint for default and red for destructive.
- **Action sheet.** Same metrics as the alert; actions stacked vertically with 8px gaps.
- **Share sheet (activity view).** Width 402px token; top radius 38px, bottom radius 0; row margin
  16px top and 15px sides; 66px circular glyphs; close button 44px.
- **Popover.** Corner radius from the popover token (38px on iOS), padding 12px 16px, max width
  280px, `popover="auto"`.
- **Menus.** `role="menu"` in a `popover="auto"`; items at least the menu item padding × 2 plus line
  height; 17px titles.
- On macOS the same dialogs become compact: min width 280px, 10px radius, window background, no
  backdrop blur, shadow `0 18px 50px rgba(0, 0, 0, 0.22)`, and actions in a trailing row.

## 6. Tinting

- The tint is the single interactive colour: links, bar buttons, prominent buttons, selected tabs,
  switches (green on iOS), and focus.
- `@basenative/ios` link colour: `#007aff` light, `#0a84ff` dark. The platform kit accent blue is
  `rgb(0, 136, 255)` light and `rgb(0, 145, 255)` dark.
- **In BaseNative the tint is the domain brand colour**, derived by `deriveTheme()` into
  `--color-tint`, `--color-tint-strong`, `--color-tint-fill`, `--color-tint-hover`,
  `--color-tint-pressed`, `--color-text-on-tint`, and `--color-tint-ring`. Apple blue is a reference
  value, not a brand.
- Prominent buttons put white (or the derived on-tint ink) on the tint fill. Bordered buttons put
  the tint on a tertiary fill. Borderless buttons are tint text only.

## 7. Vibrancy, materials, and Liquid Glass

Four materials, from most to least transparent. Each has a blur, a saturation, a composed backdrop,
and per-scheme tint, edge highlight, and shadow.

| Material | Blur | Saturate | Backdrop | Canonical |
|---|---|---|---|---|
| Ultra-thin | 8px | 160% | `blur(8px) saturate(160%)` | `--material-ultra-thin-*` |
| Thin | 12px | 170% | `blur(12px) saturate(170%)` | `--material-thin-*` |
| Regular | 20px | 180% | `blur(20px) saturate(180%)` | `--material-regular-*` |
| Thick | 30px | 190% | `blur(30px) saturate(190%)` | `--material-thick-*` |

- Apply as `background: var(--material-regular-tint); backdrop-filter: blur(var(--material-regular-blur))
  saturate(var(--material-regular-saturate)); box-shadow: var(--material-regular-highlight),
  var(--material-regular-shadow);`
- Tints: light materials are white at 0.35–0.78 alpha; dark materials are near-black greys
  (`rgb(28 28 30 / …)`) at the same alphas. Highlights are inset top lines of white.
- Use ultra-thin/thin for small floating chips and page controls, regular for bars and popovers,
  thick for title bars and large sheets.
- The platform kit exposes Liquid Glass parameters (`glass-refraction 70`, `glass-depth 30`,
  `glass-dispersion 20`, `glass-splay 20`, `glass-light-angle 0`, `glass-opacity 25`) and frost
  radii (`glass-frost-regular 6px`, `glass-frost-medium 16px`, `glass-frost-large 16px`). Frost as
  `backdrop-filter` blur is a labelled mapping, not the kit GLASS effect. Glass buttons use
  `rgba(255, 255, 255, 0.7)` with `blur(var(--bn-plat-glass-frost-regular))` and a hairline edge
  shadow; glass-prominent overlays the tint with `background-blend-mode: plus-darker`.
- Provide a solid fallback where `backdrop-filter` is unsupported, and respect
  `prefers-reduced-transparency` where available by switching to an opaque surface.
- macOS materials in the kit supply fill, opacity, and blend only (`material-*` tokens on macOS).

## 8. Typography rhythm

Eleven Dynamic Type styles at the default (Large) size, from `@basenative/ios`:

| Style | Size | Leading | Weight | Tracking | Face |
|---|---|---|---|---|---|
| Large Title | 2.125rem (34pt) | 1.2059 | 400 | -0.015em | display |
| Title 1 | 1.75rem (28pt) | 1.2143 | 400 | -0.012em | display |
| Title 2 | 1.375rem (22pt) | 1.2727 | 400 | -0.008em | display |
| Title 3 | 1.25rem (20pt) | 1.25 | 400 | -0.006em | display |
| Headline | 1.0625rem (17pt) | 1.2941 | 600 | -0.002em | text |
| Body | 1.0625rem (17pt) | 1.2941 | 400 | -0.002em | text |
| Callout | 1rem (16pt) | 1.3125 | 400 | -0.001em | text |
| Subheadline | 0.9375rem (15pt) | 1.3333 | 400 | 0em | text |
| Footnote | 0.8125rem (13pt) | 1.3846 | 400 | 0.004em | text |
| Caption 1 | 0.75rem (12pt) | 1.3333 | 400 | 0.008em | text |
| Caption 2 | 0.6875rem (11pt) | 1.1818 | 400 | 0.011em | text |

- Use the composed shorthand: `font: var(--font-body-weight) var(--font-body-size)/var(--font-body-leading) var(--font-family-text); letter-spacing: var(--font-body-tracking);`
- Large titles and titles use the display face; body and smaller use the text face.
- The platform kit adds Dynamic Type sizes xSmall to xxxLarge and accessibility sizes AX1–AX5
  (`data-bn-type`), plus loose and tight leading (`data-bn-leading`). Values are in `tokens.md`
  appendix A.4 and A.5. Honour user text scaling: keep sizes in `rem` and let rows grow.
- Platform kit weights use variable-font values: regular 400, medium 510, semibold 590, bold 700,
  heavy 800.
- Label hierarchy: primary for titles and body, secondary for detail and metadata, tertiary and
  quaternary for de-emphasised or disabled text, placeholder for input placeholders.

## 9. Spacing, margins, and radii

- Spacing follows the 8pt grid halved to 4pt steps: 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5rem
  (`space-1`…`space-8`; canonical `--spacing-1`…`--spacing-8`), plus `--spacing-12` (3rem) and
  `--spacing-20` (5rem).
- Margins: 1rem standard, 1.25rem wide. Safe areas: `env(safe-area-inset-top|right|bottom|left, 0px)`.
- Hairline: 0.5px.
- Radii: none 0, xs 0.25, sm 0.5, md 0.625, lg 0.75, xl 1, 2xl 1.25, 3xl 1.5, 4xl 1.75rem, pill
  9999px. Nested rounded shapes should be concentric: inner radius ≈ outer radius − padding.
- Platform kit control radii: buttons and segmented tracks are capsules (1000px / 100px);
  borderless large buttons 12px, borderless medium/small 40px; fields 10px. `corner-shape: squircle`
  approximates but does not equal the kit's corner smoothing.

## 10. Motion

| Preset | Duration | Curve | Use |
|---|---|---|---|
| Spring | 550ms | `cubic-bezier(0.32, 0.72, 0, 1)` | Sheets, navigation pushes, default transitions |
| Spring bouncy | 700ms | `cubic-bezier(0.34, 1.3, 0.32, 1)` | Playful emphasis, toggles settling |
| Spring stiff | 380ms | `cubic-bezier(0.36, 0.9, 0.24, 1)` | Small controls, quick state changes |
| Fade | 250ms | `cubic-bezier(0.25, 0.1, 0.25, 1)` | Opacity changes, alerts appearing |

Under `prefers-reduced-motion: reduce`, remove movement and keep short opacity fades. The platform
kits define no motion variables, so these presets come from `@basenative/ios` (marked `estimate`).

## 11. Dark mode and increased contrast

- Light is the default. Dark applies under `@media (prefers-color-scheme: dark)` unless the page
  sets `data-theme="light"`, and whenever the page sets `data-theme="dark"`. Both token sheets follow
  this rule, so one `data-theme` attribute switches every layer.
- Increased contrast (`prefers-contrast: more` or `data-bn-contrast="more"`;
  `data-bn-contrast="default"` opts out) is derived by the platform package: labels raise alpha
  toward 7:1 (primary/secondary) and 4.5:1 (tertiary), fills and overlays lose transparency,
  non-opaque separators become opaque, and accents walk in lightness. See
  [`components-and-behaviors.md`](components-and-behaviors.md#increased-contrast-derivation).

## 12. Foldables — the Duo posture standard

The iPhone Duo has one vertical fold and two postures. Folded, it is a single pane (the cover
display, a wide phone class). Unfolded, the viewport spans two segments across a vertical hinge, and
content belongs in one segment or the other, never across the crease.

Two signals, kept separate: the `spanning` media feature is the **posture** (true exactly when the
viewport crosses the fold); the breakpoint tokens are the **size** neighbourhood (`duo-inner` 939px
is the inner display's short edge, which an unfolded Duo and an iPad both meet). Ask `spanning` about
the fold; ask width about room.

Posture media queries (`POSTURE_MEDIA`):

| Name | Query |
|---|---|
| `singlePane` | `(spanning: none)` |
| `spanningVertical` | `(spanning: single-fold-vertical)` |
| `duoCover` | `(max-width: 938px)` |
| `duoInner` | `(min-width: 939px)` |

Breakpoints: watch 100, phone 390, duo-cover 446, tablet 768, duo-inner 939, desktop 1024, wide
1600px.

Fold tokens: `fold-segments 2`; `fold-segment-width env(viewport-segment-width 0 0, 100vw)`;
`fold-segment-height env(viewport-segment-height 0 0, 100vh)`; `fold-second-segment-left
env(viewport-segment-left 1 0, 100vw)`; `fold-crease-safe-margin 1rem`. Each `env()` has a
single-pane fallback, so the helpers are safe on screens that do not fold.

Posture utilities (emitted into `@layer layout`; class names shown as in the source, `bn-ios-*`):

```css
@layer layout {
  .bn-ios-panes { display: grid; grid-template-columns: minmax(0, 1fr); }
  .bn-ios-pane { min-inline-size: 0; }
  .bn-ios-crease-avoid { max-inline-size: var(--bn-ios-fold-segment-width); }

  @media (spanning: single-fold-vertical) {
    .bn-ios-panes {
      grid-template-columns: env(viewport-segment-width 0 0, 100vw) env(viewport-segment-width 1 0, 100vw);
      column-gap: calc(env(viewport-segment-left 1 0, 100vw) - env(viewport-segment-width 0 0, 100vw));
    }
    .bn-ios-panes > .bn-ios-pane:first-child { padding-inline-end: var(--bn-ios-fold-crease-safe-margin); }
    .bn-ios-panes > .bn-ios-pane:last-child { padding-inline-start: var(--bn-ios-fold-crease-safe-margin); }
  }
}
```

- `.bn-ios-panes`: one column on a single pane; when spanning, two columns sized by the segments and
  gapped by the hinge.
- `.bn-ios-pane`: one pane; under spanning, the fold-facing sides keep the crease clearance.
- `.bn-ios-crease-avoid`: an element that must live in one segment is never wider than a segment.
- The platform kit also has device axes `duo-inner-landscape`, `duo-inner-portrait`,
  `duo-outer-landscape`, `duo-outer-portrait`, and `ipad`, which adjust dimension tokens
  (`tokens.md` appendix A.3).

## 13. Provenance

`@basenative/ios` `PROVENANCE`, per group:

| Group | Standing |
|---|---|
| System, label, background, fill, separator colours; link | documented |
| Type metrics (sizes, leading, weights) | documented |
| Font families | documented |
| Spacing | documented |
| Fold geometry | documented (crease clearance fitted to the 16pt step) |
| Type tracking | estimate |
| Glass (all channels) | estimate |
| Radii | estimate |
| Layout constants | estimate |
| Breakpoints | estimate |
| Motion | estimate |

The kit measurement pass landed in `@basenative/platform`; where the two differ (for example accent
blue `#007aff` vs `rgb(0, 136, 255)`), the platform kit is the newer measurement and the iOS package
keeps the classic UIColor values its existing consumers use. BaseNative brand tints override both.
