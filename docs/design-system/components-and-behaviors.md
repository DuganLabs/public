# Components and behaviours

Distilled from `@basenative/platform@2.1.0`: `src/components.css`, `src/components.js`,
`src/behavior.js`, `src/contrast.js`, `src/platform.js`, `src/verify.js`, `src/html.js`, `src/ids.js`,
`src/catalog.js`, `src/catalog.css`, `catalog/server.js`, `README.md`, and `types/*`. Token names are
quoted as **source names** (`--bn-plat-*`); new CSS uses the canonical names in
[`tokens.md`](tokens.md#canonical-token-mapping).

## 1. Principles

- **Semantic hosts.** Every control is a real HTML element: `button`, `a`, `dialog`, `details`,
  `input`, `select`, `textarea`, `fieldset`, `progress`, `table`, `ul`/`li`, `nav`, `search`,
  `output`, `aside`, `article`, `section`, and the popover API.
- **Attribute styling, no class, no style.** Kit controls are selected by `data-bn="bn-*"`. The
  `bn-` prefix kept them from restyling `@basenative/components` controls (`data-bn="button"`). The
  HTML helper `attrs()` throws if a renderer is given `class` or `style`, and escapes all text and
  attributes (`escapeHtml`, `escapeAttr`).
- **Tokens drive appearance.** Colours, type, and geometry come from kit tokens. Captured iOS
  component measurements that are not variables (button padding, segmented shadow, alert radius,
  list row, page dots) are written in the component rules and recorded below.
- **Axes on ancestors.** Platform, scheme, contrast, type size, leading, device, and control size
  are attributes on an ancestor (see §5).
- **Layers.** `@layer tokens, components, states;` — tokens first, component rules next, interaction
  states last so states win without specificity fights.
- **Ids.** `nextId(prefix)` returns `bn-<prefix>-<n>`; call `resetIds()` at the start of each server
  render so hydration matches, or pass explicit `id`s.

### Apple Human Interface Guidelines

Use these design references alongside the shared BaseNative layers and semantic web guidance.
[Design system overview](README.md) · [Modern web guidance](modern-web-guidance.md)

- Respect safe areas as [layouts](https://developer.apple.com/design/human-interface-guidelines/layout) switch from [tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) to [sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars). Preserve the current route.
- Place [search](https://developer.apple.com/design/human-interface-guidelines/search-fields) and [view switches](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) in a [toolbar](https://developer.apple.com/design/human-interface-guidelines/toolbars) above [results](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), including empty states.
- Label [fields](https://developer.apple.com/design/human-interface-guidelines/text-fields). Open one [picker](https://developer.apple.com/design/human-interface-guidelines/pickers) and restore focus when its [popover](https://developer.apple.com/design/human-interface-guidelines/popovers) closes.
- Show pending and confirmed states inline with [feedback](https://developer.apple.com/design/human-interface-guidelines/feedback). Reserve [alerts](https://developer.apple.com/design/human-interface-guidelines/alerts) for decisions that interrupt work.
- Check [materials](https://developer.apple.com/design/human-interface-guidelines/materials) and [color](https://developer.apple.com/design/human-interface-guidelines/color) in [both themes](https://developer.apple.com/design/human-interface-guidelines/dark-mode). Support [text scaling](https://developer.apple.com/design/human-interface-guidelines/typography), [reduced motion](https://developer.apple.com/design/human-interface-guidelines/motion) and [keyboard access](https://developer.apple.com/design/human-interface-guidelines/accessibility).

## 2. Shared control reset

Buttons and button-like hosts (`bn-button`, `bn-popup-button`, `bn-pulldown-button`, `bn-action`,
`bn-menu-item`, `bn-toolbar-item`, `bn-key`, `bn-date-chip`, `bn-date-day`, `bn-page-dot`,
`bn-share-action`, `bn-share-close`, `bn-color-swatch`, `bn-stepper-dec`, `bn-stepper-inc`,
`bn-popover-button`, `bn-tooltip-button`, `bn-menubar-item`) reset to `font: inherit; color: inherit;
background: transparent; border: 0; padding: 0; cursor: pointer;`. Icon slots (`bn-symbol`) are
`inline-block` with `line-height: 1`.

`data-present="inline"` on dialogs, menus, popovers, and context menus makes them `position: static;
display: block` for catalog display.

## 3. Component catalog

52 renderers are shipped in `apps/basenative-framework/workspace/packages/components/src/`. Controls not yet shipped as standalone renderers are explicitly tagged **`(status: planned)`** below so docs and code stay aligned. "Host" is the rendered element; metrics are the iOS defaults unless marked macOS.

### 3.1 Buttons and menus

| Control | Host and semantics | Anatomy and metrics |
|---|---|---|
| Button | `<button type="button">`, or `<a href>` when `href` is given. `data-variant`, `data-size`, `data-label`, `data-destructive`, `data-force`. Icon-only gets `aria-label`. | Inline-flex, centred, gap 4px, capsule radius 1000px, Body type. Sizes: large min-height 50px, padding 14px 20px; medium 34px, 7px 14px; small 28px, 4px 10px, gap 3px. Defaults: variant `prominent`, size `large`, label `title`. Variants: **prominent** accent-blue fill, white text; **bordered** tertiary fill, blue text; **borderless** transparent, blue text, radius 12px (large) or 40px (medium/small); **glass** `rgba(255,255,255,0.7)`, `backdrop-filter: blur(frost-regular)`, shadow `0 8px 15px #00000005, -1.25px 0 0 -0.75px #e6e6e6, 1.25px 0 0 -0.75px #e6e6e6`, primary label; **glass-prominent** tint over `rgba(255,255,255,0.94)` with `plus-darker` blend, white text, medium weight. Glass padding: small 5px 10px, medium 8px 12px, large 16px 20px. Icon-only: square (50/34/28px), radius 500px. Destructive: prominent red fill with white text; bordered destructive-background fill with red text; other variants red text. macOS: height, padding, radius, and font from `control-global-*` and `control-button-*` tokens; bordered is opaque primary fill with primary label. `@supports (corner-shape: squircle)` applies squircle corners to buttons, segmented, alert, action sheet. |
| Pop-up button `(status: planned)` | `native: true` → `<select>`; otherwise `<button popovertarget>` + menu. | iOS: min-height 44px, padding 13px 0, blue, 18px semibold, trailing ▾ glyph. macOS: control height, popup inset, global radius, opaque primary fill, primary label. |
| Pull-down button `(status: planned)` | `<button popovertarget>` + menu | Same metrics as pop-up button. |
| Menu | `<div role="menu" popover="auto" aria-label>` (no popover when inline) of `<button role="menuitem">` | Column, min-width 200px, padding top from menu group token (6px), radius popover token (10px), background `color-bg`. Item min-height = 2 × item vertical padding (10px) + title line height (18px); padding 10px 16px; 17px title. macOS item height and font from `control-menu-*`. |
| Menu item | `<button type="button" role="menuitem">`, optional `disabled` | See menu. |
| Context menu `(status: planned; related: dropdown-menu)` | Wrapper around a menu | Radius from `other-cut-corners-tl` (30px), background overlays default, padding 8px. |
| Menu bar `(status: planned)` | `<header>` of `<button>` items | 49px bar metrics. iOS status-bar height is a dimension token; the macOS bar follows the HIG. |

### 3.2 Selection and value controls

| Control | Host and semantics | Anatomy and metrics |
|---|---|---|
| Segmented | `<fieldset role="radiogroup" aria-label>` of `<label>` + visually hidden `<input type="radio">`; `data-size` | Track min-height 50px (small 32px), radius 100px, tertiary fill. Segment padding 3px 6px, capsule, 13.33px/18px, -0.08px tracking, semibold. Selected (`:has(input:checked)` or `data-selected="true"`): selected-fill token, shadow `0 2px 20px #0000000f`. Radio inputs are `appearance: none`, 1×1px, opacity 0. macOS: control height, global radius, opaque primary fill; selected segment accent blue with white text (VERIFY: kit colour unsettled). |
| Switch | `<label>` + `<input type="checkbox" role="switch" aria-checked>` + label span | Track 51×31px (HIG size), radius 31px, tertiary fill off, accent green on; knob 27px white circle, inset 2px, shadow `0 2px 4px rgba(0,0,0,0.15)`, moves to left 22px when on. macOS: track and knob from Toggle (Switch) tokens. |
| Checkbox | `<label>` + `<input type="checkbox">` | 22×22px, 1px opaque separator border, background `color-bg`, radius 6px. Checked: accent blue fill and border, `inset 0 0 0 4px` white ring. macOS: size and radius from Checkboxes tokens. |
| Radio | `<label>` + `<input type="radio" name>` | As checkbox but circular. macOS size from Radio Button tokens. |
| Slider `(status: planned)` | `<label>` + label span + `<input type="range" min max value>` (defaults 0, 100, 50) | `accent-color` accent blue. |
| Dial `(status: planned)` | `<label>` + `<input type="range">` (default 25), optional `aria-valuetext` | Input 64×64px. macOS knob from Dial tokens. |
| Stepper | `<span>` with decrement `<button aria-controls>`, `<input type="number" aria-label>`, increment `<button aria-controls>` | Min-height 32px, capsule, tertiary fill, hidden overflow; input 4ch wide, centred; buttons min-width 32px, blue. macOS from stepper tokens. |
| Progress | `<progress value max aria-label>` (max default 1) | 160×4px, radius 4px, tertiary track, blue value. No `value` = indeterminate. |
| Spinner | `<progress aria-label>` without value | 20×20px circle, 2px tertiary ring, blue top, transparent background. |
| Page control `(status: planned)` | `<nav role="radiogroup" aria-label>` of `<button role="radio" aria-checked aria-label="Page n">` | Min-height 44px, padding 8px 12px, capsule, ultra-thin material with regular frost blur; dots 8×8px circles, tertiary label inactive, primary label active. |

### 3.3 Text entry and pickers

| Control | Host and semantics | Anatomy and metrics |
|---|---|---|
| Field | `<label>` + label span + `<input>` or `<textarea>` (`multiline`) | Control: tertiary fill, no border, radius 10px, min-height 34px, padding 7px 12px, Body type. macOS: control height, field insets, global radius, control font, opaque primary fill. |
| Search | `<search role="search">` + `<label for>` + `<input type="search">` | Same field metrics. |
| Combobox | `<label>` + `<input type="text" list>` + `<datalist>` | Same field metrics. macOS only in the kits. |
| Colour well `(status: planned)` | `<label>` + `<input type="color">` (default `#0088ff`) | Width/height from colour well tokens (32×16px fallback), 1px opaque separator border. |
| Colour picker `(status: planned)` | Well `<button commandfor command="show-modal" aria-haspopup="dialog">` + `<dialog>` with title and swatch grid | Swatch grid 6 × 28px, gap 8px; swatches 28px circles coloured by `background: attr(data-color type(<color>), <blue>)`. Default swatches are the kit accents: `#ff383c #ff8d28 #ffcc00 #34c759 #00c8b3 #00c3d0 #00c0e8 #0088ff #6155f5 #cb30e0 #ff2d55 #ac7f5e`. Glass background. |
| Date picker `(status: planned; related: calendar)` | Two chips (`bn-date-chip`, `commandfor`/`command="show-modal"`) + `<dialog aria-label="Date">` with `<table>` and caption | Chips min-height 34px, padding 0 12px, radius 100px, tertiary fill, gap 6px. Dialog radius 13px, padding 12px. Days 38×38px circles; selected day accent blue with white text. |
| Image well `(status: planned)` | `<label>` + `<input type="file" accept="image/*">` + optional `<img>` preview | Column, gap 8px; preview 64×64px, `object-fit: cover`, radius 8px. |

### 3.4 Lists, tables, and content

| Control | Host and semantics | Anatomy and metrics |
|---|---|---|
| List | `<ul>`, `data-grouped="true"` for inset grouped | No markers, background `color-bg`; grouped: grouped-secondary background, radius 10px, hidden overflow. |
| List row | `<li>`, `data-swipe="true"` | Flex, space-between, min-height 52px, padding 0 16px, gap 12px, bottom hairline in non-opaque separator. Detail in secondary label. Swipe paints `inset -72px 0 0` accent blue with right radius 100px. |
| Table | `<table>` + `<thead>`/`<tbody>`, `<th>`/`<td>`, `tr[data-selected]` | Full width, Body type; cells `text-align: start`, padding 6px 8px, bottom hairline; selected row uses the macOS selected-active table background with white text. |
| Disclosure | `<details>` + `<summary>` + `<p>` | Summary pointer cursor, min-height control height (28px fallback), radius 6px. |
| Form | `<form>` of fields + prominent large submit button (`type="submit"`) | Column, gap 12px. |
| Group | `<fieldset>` + `<legend>` | Column, gap 12px, 1px separator border, global radius (8px fallback), padding 12px. |
| Scroll `(status: planned)` | `<div tabindex="0">` | Max-height 120px, `overflow: auto`, `scrollbar-color` from scrollbar token. |
| Empty state | `<section data-kind="title|symbol|circle">` + optional symbol + `<h2>` + `<p>` | Centred column, gap 4px, padding 0 36px 36px; symbol 64px circle tertiary fill; title 22px semibold; description 22px medium secondary label. |
| App icon | `<span role="img" aria-label>` with monogram | Size from app icon token (64px), radius 0.26 × size (kit grid 256, radius 66.56), accent blue, white semibold monogram. No Apple artwork. |
| Widget | `<article>` + `<h2>` + `<p>` | 160px wide, padding 16px, radius 22px, secondary background. |
| Notification | `<output role="status">` + `<strong>` title + message | Column, gap 2px, 300px wide, padding 14px, radius 16px, secondary background. |

### 3.5 Presentation and chrome

| Control | Host and semantics | Anatomy and metrics |
|---|---|---|
| Alert | `<dialog role="alertdialog" aria-labelledby>` + `<h2>` title + `<p>` message + action list of `<button data-role>` | 300px, padding 14px, radius 34px, `rgba(255,255,255,0.7)` + medium frost blur, shadow `0 8px 48px #00000040`. Title semibold Body; message Body, margin 4px 0 12px. Actions column gap 8px; action min-height 48px, padding 13px 16px, radius 100px, `rgba(255,255,255,0.6)`, semibold; destructive red, default blue. Default action `{ label: 'OK', role: 'default' }`. |
| Action sheet `(status: planned)` | `<dialog>` + title + message + actions | Same metrics as alert. |
| Dialog | `<dialog aria-label>` + title + message + actions | Padding 16px, background `color-bg`. macOS: min-width 280px, radius 10px, window background, no blur, shadow `0 18px 50px rgba(0,0,0,0.22)`; actions row, end-aligned, control height. |
| Sheet | `<dialog aria-label>` + grabber + title + body | Padding 16px; radius top 38px, bottom 58px (tokens). Grabber 60×4px, centred, margin-bottom 12px, radius 4px, tertiary fill. |
| Share sheet `(status: planned)` | `<dialog aria-label>` + row of actions + close button | Width 402px; radius top 38px, bottom 0; padding 16px 15px; action column gap 6px, Caption 1; glyph 66px circle vibrant tertiary fill; close 44×44px circle tertiary fill. |
| Popover | `<button popovertarget>` + `<div popover="auto">` | Column, min-width 200px; radius 38px (popover token), padding 12px 16px, max-width 280px. |
| Tooltip | `<button popovertarget>` + `<span popover="hint">` | Padding 4px 8px, radius 6px, 1px inner stroke, Caption 1. |
| Tab bar | `<nav aria-label>` of `<a data-bn="bn-tab" aria-current="page">` | Min-height 49px, padding 0 16px, `space-around`; tab column, gap 2px, padding 8px, Caption 2, secondary label; current tab selection colour, semibold. |
| Toolbar | `<div role="toolbar" aria-label>` of `<button>` items | 49px bar metrics, gap 8px. |
| Input accessory `(status: planned)` | `<div role="toolbar" aria-label>` of key `<button>`s (default `ABC`, `space`, `return`) | 49px bar; key min 50×43px, padding 0 8px, radius 8.5px, white, shadow `0 1px 0` opaque separator. |
| Sidebar | `<aside>` + `<nav aria-label>` of `<a aria-current>` | Min-width 220px, padding 8px, inactive sidebar background; nav column gap 2px; item padding 6px 8px, radius 6px; current item active sidebar background. |
| Window `(status: planned)` | `<section>` + `<header>` title bar with `<h2>` + body | Radius 10px, hidden overflow, window background, 1px separator border; title bar padding 8px 12px, thick material; body padding 12px. |

Titles inside window, dialog, sheet, widget, empty state, and colour picker are `margin: 0;
font-size: inherit` so the surrounding type style applies.

## 4. States and focus

In `@layer states`:

- **Focus:** `:focus-visible` (and `data-force="focus"`) on button, menu item, popup button, field
  control, switch input, checkbox, and radio draws `outline: 2px solid <accent blue>;
  outline-offset: 2px`. In BaseNative use the canonical `--color-focus-ring` / `--shadow-focus-ring`.
- **Hover:** menu item `:hover` and forced hover use `filter: brightness(0.95)`.
- **Active:** button `:active` and forced active use `filter: brightness(0.92)` (macOS pressed fills
  were not readable in the kit; see VERIFY).
- **Disabled:** `cursor: default`. Prominent and bordered disabled buttons get tertiary fill and
  tertiary label; borderless and glass disabled buttons get `opacity: 0.5`; disabled segmented,
  switch, and field controls get `opacity: 0.5`. BaseNative rule: a disabled ringed light-fill button
  keeps its 1px ring at full opacity (PR #433).
- `data-force="hover|focus|active|disabled"` lets the catalog show states statically.

## 5. Platform axes and detection

| Attribute | Values | Class mirror |
|---|---|---|
| `data-bn-platform` | `ios` (default), `macos` | `bn-platform-ios`, `bn-platform-macos` |
| `data-theme` | `light`, `dark` (also `prefers-color-scheme`) | — |
| `data-bn-contrast` | `more`, `default` (also `prefers-contrast: more`) | `bn-contrast-more` |
| `data-bn-type` | `xsmall`, `small`, `medium`, `large`, `xlarge`, `xxlarge`, `xxxlarge`, `ax1`–`ax5` | `bn-type-*` |
| `data-bn-leading` | `loose`, `tight` | `bn-leading-*` |
| `data-bn-device` | `iphone`, `ipad`, `duo-inner-landscape`, `duo-inner-portrait`, `duo-outer-landscape`, `duo-outer-portrait` | `bn-device-*` |
| `data-bn-control` | `mini`, `small`, `medium`, `large`, `xl` | `bn-control-*` |

Default with no attribute: iOS, light, Dynamic Type Large, iPhone; medium macOS control-size tokens
are also defined so the names exist.

`detectPlatform(nav, matchMedia)` rules, in order:

1. UA matches `iPhone|iPod` → iOS, device `iphone`.
2. UA matches `iPad` → iOS, device `ipad`.
3. UA matches `Macintosh` and coarse pointer (`maxTouchPoints > 1` or `(pointer: coarse)`) → iOS,
   device `ipad`.
4. UA matches `Macintosh` → macOS, control `medium`.
5. Coarse pointer or `(hover: none)` → iOS, device `iphone`.
6. Otherwise → macOS, control `medium`.

`applyPlatform(root, detected)` sets `data-bn-platform`, `data-bn-device`, and `data-bn-control`
**only where absent**, so an explicit choice wins. `initPlatform(root)` applies the platform to
`document.documentElement` (or `root`) and binds keyboard behaviour.

## 6. Keyboard behaviour

`bindPlatform(root)` binds one `keydown` listener per root (guarded by
`data-bn-platform-bound="true"`). Native `dialog`, `details`, checkbox, radio, and range inputs keep
the browser's own keys.

- **Menus** (`bn-menu`, `bn-context-menu`), `handleMenuKeydown`: ArrowDown/ArrowUp move focus among
  enabled `[role="menuitem"]`, wrapping; Home/End go to first/last; Escape closes the nearest
  `[popover]` with `hidePopover()` and returns focus to the `[popovertarget]` opener.
- **Radio groups** (`bn-segmented`, `bn-page-control`), `handleRadioGroupKeydown`: horizontal by
  default (ArrowRight next, ArrowLeft previous); `aria-orientation="vertical"` uses ArrowDown/ArrowUp.
  Home/End go to first/last; movement wraps; the target gets `aria-checked="true"` and focus.
  (Segmented controls built from native radio inputs already get native arrow behaviour.)
- **Toolbars** (`bn-toolbar`, `bn-input-accessory`), `handleToolbarKeydown`: ArrowRight/ArrowLeft
  move among enabled `button, a, input`, wrapping; Home/End go to first/last.
- The segmented control's hidden radio inputs are visually hidden with `appearance: none`, 1×1px,
  opacity 0; keep a visible focus indicator on the segment label when adopting this pattern
  (`label:has(input:focus-visible)`).

## 7. Increased contrast derivation

The kits define only Light and Dark, so increased contrast is **derived** (`contrast.js`,
`derivePalette(colors, scheme, backgroundName)`), and every derived colour is labelled as such.

Colour helpers: `parseHex`, `parseColor` (hex, rgb/rgba), `formatColor`, `luminance` (WCAG relative
luminance), `composite(fg, bg)` (alpha compositing), `contrastRatio(a, b)`, `rgbToHsl`, `hslToRgb`,
`resolveEntry(entry, scheme)`, `colorSlug(name)`.

Classification (`classify(name, rgb)`):

| Kind | Names |
|---|---|
| unchanged | backgrounds, window background, sidebar bg, grays black/white, grays gray 2–6 |
| separator | non-opaque or vibrant separators; any translucent separator |
| overlay | names containing `overlay` |
| label | names containing `label` |
| fill | translucent fills, `bg -` names, other translucent colours |
| accent | accents, `grays/gray`, tab bar, other opaque colours |

Adjustments:

- **Labels** (`raiseLabel`): target 7:1 for primary and secondary labels, 4.5:1 for tertiary. If the
  current ratio already meets the target, alpha rises by 0.12; otherwise a 24-step binary search
  finds the lowest alpha that meets the target. Alpha never drops below the original and is rounded
  to 3 decimals (`withContrastFloor`). Translucent foregrounds are composited over the background
  before the ratio is computed.
- **Fills** (`raiseFill`): alpha becomes `min(0.9, alpha × 1.6)`; if the composited fill is under
  1.25:1 against the background, alpha rises (up to 0.9) until it reaches 1.25:1.
- **Overlays** (`raiseOverlay`): alpha × 1.25, capped at 0.85, never below the original.
- **Separators**: non-opaque separators take the Separators/Opaque value.
- **Accents** (`walkAccent`): keep hue and saturation, move lightness by 0.02 steps away from the
  background (darker on light backgrounds, lighter on dark). Below 4.5:1 it walks until 4.5:1 (max 46
  steps); at or above 4.5:1 it walks up to 4 steps while contrast improves.

## 8. WCAG 2.2 AA checklist for components

- Text contrast ≥ 4.5:1 (≥ 3:1 for large text: 24px, or 18.66px bold). Non-text UI (control
  boundaries, focus rings, state indicators) ≥ 3:1.
- Secondary labels are translucent greys; check them composited over the actual surface.
- Target size ≥ 44×44px for touch (`--size-target-min: 2.75rem`); WCAG 2.2 minimum is 24×24px
  (`--size-target-floor`). Small and medium iOS buttons (28/34px) and 22px checkboxes need an
  expanded hit area on touch.
- Every control has an accessible name (visible label, `aria-label`, or `<label for>`).
- Focus is visible and not obscured (2px outline, 2px offset minimum).
- Status changes use live regions (`<output role="status">` for notifications).
- Light fills under 3:1 against the page keep the fill and add a 1px ring of ≥ 3:1
  (`--color-tint-ring`; basenative `#b28d00`, hipowerinc `#a39300`).

## 9. Catalog

`catalogPage()` renders one document with every control on stages: iOS light, iOS dark, iOS increased
contrast, Dynamic Type xxxLarge, macOS light, macOS dark, macOS Large control, and the VERIFY list.
It links `tokens.css`, `components.css`, and `catalog.css`; `catalog/server.js` serves it on port
4317. `catalog.css` styles only the catalog chrome (page `#e7e7ea`, text `#1d1d1f`, stages radius
16px, labels 13px weight 590). Use the same stage matrix for visual QA of BaseNative components.

## 10. Open verification items

`VERIFY` — items the 1024×594 page screenshots could not settle. Shapes the shots did confirm
(switch pill, split stepper, slider knob, sheet grabber, rounded fields, tab bar, notification card,
macOS bordered and prominent buttons, macOS alert button row, joined macOS segments) are implemented
and not listed.

| Id | Topic | Detail |
|---|---|---|
| `pixel-fit` | Fit-to-page screenshots | Every unread page was checked as a 1024×594 fit of the whole Figma page. Dense pages (Keyboards, Sidebars, Toolbars, Lists and Tables, Windows, Menu Bar and Dock) do not yield reliable pixel measurements. Those controls use `tokens.json` plus the HIG. |
| `macos-clicked` | macOS pressed fills | The Buttons page shows idle bordered gray and prominent blue, including capsule Large and XL. Clicked and disabled fills are not readable at this size, so pressed state is a brightness filter rather than a kit colour. |
| `macos-segment-fill` | macOS selected segment fill | The segmented-control page shows a joined control. Whether the selected cell is accent blue or a darker gray is not measurable in the fit. The catalog uses Accents/Blue. |
| `ios-switch-size` | iOS switch pixels | The Toggles page confirms a pill, gray off and green on, with a white knob. The 51×31 size is the HIG control, not a measurement from the screenshot. |
| `material-blur` | Material blur radii | Materials pages were screenshotted, but the blur radius is not readable. `macos.materials` still supplies fill, opacity, and blend only. Frost-as-blur remains a mapping of the Liquid Glass frost number, not the kit GLASS effect. |
| `macos-title-2-family` | macOS Title 2 Emphasized font | The text style is "Inter Bold" in the kit file. Weight 700 is emitted. The family token is `--bn-plat-font-title-2-emphasized-family` and is likely a Figma fallback. |
| `corner-smoothing` | Corner smoothing | `corner-shape: squircle` does not reproduce Figma smoothing 0.6. Captured controls still use the kit radii (1000 capsule, 12 and 40 borderless, 34 alert, 100 segmented track). |
| `motion` | Motion | Neither kit defines motion variables. No spring curves were added. |
| `increased-contrast` | Increased contrast | Derived. The kits have no increased-contrast mode. Labels raise alpha, fills and overlays lose transparency, non-opaque separators take Separators/Opaque, and opaque accents walk in lightness. |
| `symbols` | SF Symbols and app artwork | Not shipped. Icon slots are a text glyph or a monogram. Tab bar, toolbar, and share sheet use labels rather than Apple's symbol set. |

## 11. Kit hairline allowances

`components.css` marks kit hairlines and the focus ring with `bn-allow: DS005` comments (checkbox
and radio borders, spinner ring, colour well border, list row and table separators, tooltip stroke,
window and group borders, focus outline), recording that they are kit measurements rather than the
theme border token. In BaseNative, prefer `--color-border-separator`,
`--color-border-separator-opaque`, and `--size-hairline`.
