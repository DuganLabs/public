# Modern web guidance for BaseNative UI

How to implement the iOS foundation ([`ios-posture.md`](ios-posture.md)), tokens
([`tokens.md`](tokens.md)), and components ([`components-and-behaviors.md`](components-and-behaviors.md))
with modern, standards-based web platform features. Prefer features that are **Baseline Widely
Available**; features that are newer are marked and must degrade gracefully. Both source packages had
zero production dependencies, and BaseNative keeps that: no CSS or UI framework.

## 1. Semantic HTML first

- Use the element that already has the behaviour: `<button>` for actions, `<a href>` for navigation,
  `<nav>`, `<header>`, `<main>`, `<aside>`, `<section>`, `<article>`, `<form>`, `<fieldset>` +
  `<legend>`, `<label>`, `<details>`/`<summary>`, `<dialog>`, `<progress>`, `<output>`, `<search>`,
  `<table>` with `<th scope>`.
- Every kit control in the platform package is a semantic host. Follow that: no clickable `<div>`s.
- Style by a stable attribute hook (the repo uses `data-bn`) or a BaseNative class owned by the
  component package. Apps do not add their own styling hooks (ADR 0011).
- Give every control an accessible name; icon-only buttons get `aria-label`.
- Set `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` so
  safe-area insets work.

## 2. Native `<dialog>` and popover

- **Modal dialogs, alerts, sheets, action sheets, share sheets:** `<dialog>` opened with
  `showModal()`. The browser supplies the top layer, focus trap, Escape to close, `::backdrop`, and
  focus return. Use `role="alertdialog"` for alerts and label with `aria-labelledby`.
- **Declarative opening:** `commandfor`/`command="show-modal"` is newer; where support matters, open
  with a small script calling `showModal()`.
- **Menus, popovers, tooltips:** the `popover` attribute (`popover="auto"` for menus and popovers,
  `popover="hint"` for tooltips) with `popovertarget` on the trigger. Light-dismiss and Escape come
  for free; return focus to the opener when closing from the keyboard (see the menu behaviour).
- Style `::backdrop` with the scrim role (`--color-scrim`). Anchor popovers to their trigger with
  CSS anchor positioning where supported, with a centred or fixed fallback.
- Sheets: `dialog { margin: auto auto 0; width: 100%; }` with the sheet radii, plus
  `padding-bottom: env(safe-area-inset-bottom)`.

## 3. Cascade layers (`@layer`)

- Declare order once: `@layer tokens, layout, components, states;` (the platform sheet uses
  `tokens, components, states`; the iOS posture utilities use `layout`).
- Tokens live in `@layer tokens`, page structure in `layout`, component rules in `components`, and
  hover/active/focus/disabled in `states`, so states win without `!important`.
- Unlayered CSS beats layered CSS. ADR 0011 bans unlayered `:root` brand overrides; brand values are
  emitted into the token layer by the theme generator.

## 4. CSS custom properties

- All colour, type, spacing, radius, material, motion, and size values come from tokens. Components
  read roles (`var(--color-text-label)`), never palette steps (`--palette-*`) and never raw values.
- Use fallbacks for optional tokens: `var(--color-background-2, var(--color-background))`.
- Switch schemes and axes by redefining tokens on a scope (`[data-theme="dark"]`,
  `prefers-color-scheme`, `prefers-contrast`), not by duplicating component rules.
- Register tokens that animate with `@property` only when needed; it is optional.

## 5. Colour: `light-dark()`, `color-mix()`, relative colours

- `light-dark(<light>, <dark>)` can express a scheme pair in one declaration when
  `color-scheme: light dark` is set. The repo token sheet currently emits scheme pairs through media
  queries and `[data-theme]`; keep one mechanism per sheet.
- `color-mix(in oklch, var(--color-tint) 12%, transparent)` derives soft tint fills and hovers
  without new hex values.
- Prefer `oklch()` for derived colours: lightness steps are perceptual, and hue can be checked
  against the brand hue. Brand derivation must keep the derived hue within **±5°** of the brand hue
  (OKLCH hue gate, `HUE_GATE = 5` in `libs/basenative/src/brand.js`).
- Never introduce raw hex/rgb/hsl literals in app CSS (ADR 0011 zero-custom-UI guard).

## 6. Layout: container queries, `:has()`, logical properties

- **Container queries** (`container-type: inline-size` + `@container`) let a composite adapt to its
  slot, which matters for builder sections and fold panes. Use viewport media queries for page-level
  posture.
- **`:has()`** styles a parent from its children: `.segment:has(input:checked)`,
  `label:has(input:focus-visible)`, `form:has(:invalid)`.
- Use logical properties (`padding-inline`, `margin-block`, `inset-inline-start`) so layouts mirror
  in right-to-left languages; the fold utilities already do.
- Grid and flexbox for layout; `gap` instead of margins between siblings.
- Respect safe areas: `padding-bottom: max(var(--spacing-4), env(safe-area-inset-bottom))`.

## 7. Typography

- System font stack; `rem` sizes so user text settings scale type.
- Apply a text style as a set: size, leading, weight, tracking, family (see `tokens.md`).
- `text-wrap: balance` for headings and `text-wrap: pretty` for paragraphs are progressive
  enhancements.
- Do not disable zoom; avoid fixed heights on text containers so Dynamic Type and zoom do not clip.

## 8. Materials

- `backdrop-filter: blur(...) saturate(...)` with a translucent tint token; include
  `-webkit-backdrop-filter` for Safari.
- Provide an opaque fallback: `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))`.
- Under `prefers-reduced-transparency: reduce` (where supported), swap materials for opaque surfaces.

## 9. Motion and `prefers-reduced-motion`

- Use the motion tokens (`--motion-spring-*`, `--motion-fade-*`). Animate `transform` and `opacity`.
- Honour reduced motion:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

- Use `@starting-style` and `transition-behavior: allow-discrete` for entry/exit of dialogs and
  popovers where supported; they degrade to instant appearance.

## 10. Touch targets, focus, and input

- Interactive targets are at least **44×44 CSS px** (`--size-target-min: 2.75rem`). WCAG 2.2 minimum
  is 24×24px (`--size-target-floor`). Expand small controls with padding or a pseudo-element hit
  area.
- `:focus-visible` for keyboard focus: `outline: 2px solid var(--color-focus-ring); outline-offset: 2px;`
  Never remove outlines without a replacement.
- Use `accent-color` for native checkbox, radio, and range tinting where custom drawing is not
  needed.
- Use `@media (hover: hover)` for hover styles so touch devices do not stick in hover.
- Use `@media (pointer: coarse)` to enlarge targets on touch.

## 11. Preferences and accessibility media

| Query | Response |
|---|---|
| `prefers-color-scheme: dark` | Dark tokens unless `data-theme="light"` |
| `prefers-contrast: more` | Increased-contrast tokens unless opted out |
| `prefers-reduced-motion: reduce` | Remove movement |
| `prefers-reduced-transparency: reduce` | Opaque surfaces instead of materials |
| `forced-colors: active` | Let system colours apply; keep borders visible |
| `(spanning: single-fold-vertical)` | Two-pane fold layout |

Also: colour is never the only indicator of state; use `aria-current`, `aria-checked`, text, or
shape as well.

## 12. JavaScript

- Minimal islands only. Server-render HTML; enhance with small modules.
- Use event delegation on a root and bind once (the platform package guards with a bound flag).
- Use native APIs: `showModal()`, `close()`, `showPopover()`, `hidePopover()`, `matchMedia()`.
- Escape all interpolated text and attributes in HTML renderers.
- Deterministic ids for server rendering; reset counters per render.

## 13. Brand assets

- Favicons and marks switch between white and black with `prefers-color-scheme` (for example
  `<link rel="icon" media="(prefers-color-scheme: dark)" href="...">`), generated by
  `pnpm brand:build`.

## 14. Zero framework bloat and zero custom UI

- No CSS frameworks, CSS-in-JS, or component libraries. BaseNative components and tokens only.
- No inline `style=` attributes, `<style>` blocks in app pages, or app-specific stylesheets
  (ADR 0011). Builder manifests reject raw HTML, inline styles, and CSS fields (ADR 0012).
- Ship only the CSS a page uses; keep the core small.
- Verify with screenshots at phone and desktop widths in light and dark, keyboard-only navigation,
  and automated contrast checks before calling UI work done.
