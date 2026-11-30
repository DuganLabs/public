/**
 * The CTI+ bridge: one static block that re-points every themeable custom
 * property `@basenative/components` v4 (Trinity + core sheets) reads at this
 * package's theme names.
 *
 * WHY IT LIVES HERE AND NOT IN `components`. `components` owns components;
 * its generated token sheet is already a complete, neutral default theme and
 * it should stay ignorant that themes exist at all. `CTI_BRIDGED` is the list
 * this block actually emits, `UPSTREAM_OWNED` is the list deliberately left
 * to `components`, and `bridge.test.js` reads every stylesheet in
 * `packages/components` (core sheets + `dist/trinity.css`) and fails if a
 * consumed global token appears in neither.
 *
 * WHY THE SELECTOR LIST IS WHAT IT IS. The generated token sheet activates
 * its dark values at (0,2,0) specificity inside `@layer tokens`:
 *
 *     @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }
 *     :root[data-theme="dark"]
 *
 * Both selectors below are (0,2,1) — `html` + `:root` + one attribute — and
 * unlayered so the bridge always wins over upstream defaults in every scheme
 * context while the theme's own emitted values stay in `@layer tokens`.
 */

/** The bridge, as text. Byte-identical to `src/bridge.css`; `bridge.test.js` enforces that. */
export const BRIDGE_CSS = `/* @basenative/theme — the CTI+ bridge.
   Generated from src/bridge.js; edit that, not this. See the rationale there
   for why both selectors are (0,2,1) and why this block is unlayered. */
html:root[data-theme],
html:root:not([data-theme="light"]) {
  /* Ramps */
  --palette-gray-50: var(--palette-theme-neutral-50);
  --palette-gray-100: var(--palette-theme-neutral-100);
  --palette-gray-200: var(--palette-theme-neutral-200);
  --palette-gray-300: var(--palette-theme-neutral-300);
  --palette-gray-400: var(--palette-theme-neutral-400);
  --palette-gray-500: var(--palette-theme-neutral-500);
  --palette-gray-600: var(--palette-theme-neutral-600);
  --palette-gray-700: var(--palette-theme-neutral-700);
  --palette-gray-800: var(--palette-theme-neutral-800);
  --palette-gray-900: var(--palette-theme-neutral-900);
  --palette-gray-950: var(--palette-theme-neutral-950);
  --palette-primary-50: var(--palette-theme-primary-50);
  --palette-primary-600: var(--palette-theme-primary-600);
  --palette-primary-700: var(--palette-theme-primary-700);

  /* Trinity & core surfaces */
  --color-background: var(--color-bkg-theme-surface);
  --color-background-2: var(--color-bkg-theme-surface-subtle);
  --color-background-3: var(--color-bkg-theme-surface-raised);
  --color-background-grouped: var(--color-bkg-theme-surface-sunk);
  --color-background-grouped-2: var(--color-bkg-theme-surface-raised);
  --color-background-grouped-3: var(--color-bkg-theme-surface-subtle);
  --color-surface: var(--color-bkg-theme-surface);
  --color-surface-muted: var(--color-bkg-theme-surface-sunk);

  /* Trinity fills */
  --color-fill: var(--color-bkg-theme-surface-sunk);
  --color-fill-2: var(--color-bkg-theme-surface-subtle);
  --color-fill-3: var(--color-bkg-theme-surface-subtle);
  --color-fill-4: var(--color-bkg-theme-surface-subtle);

  /* Trinity & core ink */
  --color-text-label: var(--color-text-theme-ink);
  --color-text-label-2: var(--color-text-theme-ink-muted);
  --color-text-label-3: var(--color-text-theme-ink-subtle);
  --color-text-label-4: var(--color-text-theme-ink-subtle);
  --color-text-label-placeholder: var(--color-text-theme-ink-subtle);
  --color-text: var(--color-text-theme-ink);
  --color-text-muted: var(--color-text-theme-ink-muted);

  /* Borders & separators */
  --color-border: var(--color-border-theme);
  --color-border-strong: var(--color-border-theme-strong);
  --color-border-focus: var(--color-border-theme-focus);
  --color-border-separator: var(--color-border-theme);
  --color-border-separator-opaque: var(--color-border-theme-control);

  /* Brand tint & primary */
  --color-tint: var(--color-bkg-theme-primary);
  --color-tint-strong: var(--color-text-theme-slot-primary);
  --color-tint-hover: var(--color-bkg-theme-primary-hover);
  --color-tint-pressed: var(--color-bkg-theme-primary-hover);
  --color-tint-fill: var(--color-bkg-theme-slot-primary);
  --color-text-on-tint: var(--color-text-theme-on-primary);

  /* Scrim */
  --color-scrim: var(--color-bkg-theme-scrim);

  /* Trinity status signals */
  --color-danger: var(--color-border-theme-slot-error);
  --color-danger-strong: var(--color-text-theme-slot-error);
  --color-danger-solid: var(--color-bkg-theme-slot-error-solid);
  --color-danger-solid-pressed: var(--color-bkg-theme-slot-error-solid);
  --color-danger-fill: var(--color-bkg-theme-slot-error);
  --color-text-on-danger: var(--color-text-theme-slot-error-on-solid);
  --color-success: var(--color-border-theme-slot-success);
  --color-success-strong: var(--color-text-theme-slot-success);
  --color-success-fill: var(--color-bkg-theme-slot-success);
  --color-warning: var(--color-border-theme-slot-warning);
  --color-warning-strong: var(--color-text-theme-slot-warning);
  --color-warning-fill: var(--color-bkg-theme-slot-warning);

  /* Type, geometry, and motion */
  --font-family-text: var(--font-family-theme-sans);
  --font-family-display: var(--font-family-theme-sans);
  --font-family-mono: var(--font-family-theme-mono);
  --font-family-sans: var(--font-family-theme-sans);
  --font-family-code: var(--font-family-theme-mono);
  --size-radius-xs: var(--size-radius-theme-sm);
  --size-radius-legacy-md: var(--size-radius-theme-md);
  --size-radius-sm: var(--size-radius-theme-lg);
  --size-radius-md: var(--size-radius-theme-md);
  --size-radius-lg: var(--size-radius-theme-xl);
  --size-radius-xl: var(--size-radius-theme-xl);
  --size-radius-2xl: var(--size-radius-theme-xl);
  --size-radius-control: var(--size-radius-theme-lg);
  --size-radius-container: var(--size-radius-theme-xl);
  --size-radius-sheet: var(--size-radius-theme-xl);
  --size-radius-pill: var(--size-radius-theme-full);
  --size-control: var(--size-theme-control-h);
  --size-control-sm: var(--size-theme-control-h-sm);
  --size-control-lg: var(--size-theme-control-h-lg);
  --size-control-height: var(--size-theme-control-h);
  --size-control-height-sm: var(--size-theme-control-h-sm);
  --size-control-height-lg: var(--size-theme-control-h-lg);
  --size-target-min: var(--size-theme-tap-min);
  --size-target-floor: var(--size-theme-tap-min);
  --size-control-indicator: var(--size-theme-control-indicator);
  --motion-fast: var(--motion-theme-fast);
  --motion-base: var(--motion-theme-base);
  --motion-slow: var(--motion-theme-slow);
}
`;

/**
 * Every name the bridge re-points. Derived from the text above so the two
 * cannot disagree.
 *
 * @type {readonly string[]}
 */
export const CTI_BRIDGED = Object.freeze(
  [...BRIDGE_CSS.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]).sort(),
);

/**
 * Names `@basenative/components` reads that this bridge deliberately does
 * NOT touch, with the reason. `bridge.test.js` treats anything outside
 * these two lists as drift.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const UPSTREAM_OWNED = Object.freeze({
  '--color-text-calendar-event': 'derived upstream from bridged colour tokens',
  '--color-text-syntax-attr':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-binding':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-comment':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-directive':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-function':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-interpolation':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-keyword':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-number':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-string':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-tag':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-token-item':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--color-text-syntax-token-state':
    'syntax highlight colour — the code-block sheet reads it; the bridge does not re-point a vocabulary',
  '--font-body-family': 'type system — inherits bridged --font-family-text upstream',
  '--font-body-leading': 'type system — the trinity text styles stay upstream',
  '--font-body-size': 'type system — the trinity text styles stay upstream',
  '--font-body-tracking': 'type system — the trinity text styles stay upstream',
  '--font-body-weight': 'type system — the trinity text styles stay upstream',
  '--font-callout-family': 'type system — inherits bridged --font-family-text upstream',
  '--font-callout-leading': 'type system — the trinity text styles stay upstream',
  '--font-callout-size': 'type system — the trinity text styles stay upstream',
  '--font-callout-tracking': 'type system — the trinity text styles stay upstream',
  '--font-callout-weight': 'type system — the trinity text styles stay upstream',
  '--font-caption-1-family': 'type system — inherits bridged --font-family-text upstream',
  '--font-caption-1-leading': 'type system — the trinity text styles stay upstream',
  '--font-caption-1-size': 'type system — the trinity text styles stay upstream',
  '--font-caption-1-tracking': 'type system — the trinity text styles stay upstream',
  '--font-caption-2-family': 'type system — inherits bridged --font-family-text upstream',
  '--font-caption-2-leading': 'type system — the trinity text styles stay upstream',
  '--font-caption-2-size': 'type system — the trinity text styles stay upstream',
  '--font-caption-2-tracking': 'type system — the trinity text styles stay upstream',
  '--font-caption-2-weight': 'type system — the trinity text styles stay upstream',
  '--font-footnote-family': 'type system — inherits bridged --font-family-text upstream',
  '--font-footnote-leading': 'type system — the trinity text styles stay upstream',
  '--font-footnote-size': 'type system — the trinity text styles stay upstream',
  '--font-footnote-tracking': 'type system — the trinity text styles stay upstream',
  '--font-headline-family': 'type system — inherits bridged --font-family-text upstream',
  '--font-headline-leading': 'type system — the trinity text styles stay upstream',
  '--font-headline-size': 'type system — the trinity text styles stay upstream',
  '--font-headline-tracking': 'type system — the trinity text styles stay upstream',
  '--font-headline-weight': 'type system — the trinity text styles stay upstream',
  '--font-large-title-leading': 'type system — the trinity text styles stay upstream',
  '--font-large-title-size': 'type system — the trinity text styles stay upstream',
  '--font-large-title-tracking': 'type system — the trinity text styles stay upstream',
  '--font-leading-normal': 'type scale — see README, "What the bridge leaves alone"',
  '--font-size-2xl': 'type scale — see README, "What the bridge leaves alone"',
  '--font-size-lg': 'type scale — see README, "What the bridge leaves alone"',
  '--font-size-sm': 'type scale — see README, "What the bridge leaves alone"',
  '--font-size-xs': 'type scale — see README, "What the bridge leaves alone"',
  '--font-subheadline-family': 'type system — inherits bridged --font-family-text upstream',
  '--font-subheadline-leading': 'type system — the trinity text styles stay upstream',
  '--font-subheadline-size': 'type system — the trinity text styles stay upstream',
  '--font-subheadline-tracking': 'type system — the trinity text styles stay upstream',
  '--font-subheadline-weight': 'type system — the trinity text styles stay upstream',
  '--font-title-1-family': 'type system — inherits bridged --font-family-display upstream',
  '--font-title-2-family': 'type system — inherits bridged --font-family-display upstream',
  '--font-title-2-leading': 'type system — the trinity text styles stay upstream',
  '--font-title-2-size': 'type system — the trinity text styles stay upstream',
  '--font-title-2-tracking': 'type system — the trinity text styles stay upstream',
  '--font-title-3-family': 'type system — inherits bridged --font-family-display upstream',
  '--font-title-3-leading': 'type system — the trinity text styles stay upstream',
  '--font-title-3-size': 'type system — the trinity text styles stay upstream',
  '--font-title-3-tracking': 'type system — the trinity text styles stay upstream',
  '--font-title-3-weight': 'type system — the trinity text styles stay upstream',
  '--font-weight-bold': 'type scale — see README, "What the bridge leaves alone"',
  '--font-weight-medium': 'type scale — see README, "What the bridge leaves alone"',
  '--font-weight-regular': 'type scale — see README, "What the bridge leaves alone"',
  '--font-weight-semibold': 'type scale — see README, "What the bridge leaves alone"',
  '--layer-chrome': 'stacking order',
  '--layer-overlay': 'stacking order',
  '--layer-raised': 'stacking order',
  '--material-regular-blur':
    'material — a platform-layer treatment; the app supplies it, not the theme',
  '--material-regular-saturate':
    'material — a platform-layer treatment; the app supplies it, not the theme',
  '--material-regular-tint':
    'material — a platform-layer treatment; the app supplies it, not the theme',
  '--motion-fade-curve': 'easing curve',
  '--motion-fade-duration': 'motion detail beyond the three bridged durations — upstream-owned',
  '--motion-spring-stiff-curve': 'easing curve',
<<<<<<< HEAD
  '--motion-spring-stiff-duration': 'motion detail beyond the three bridged durations — upstream-owned',
=======
  '--motion-spring-stiff-duration':
    'motion detail beyond the three bridged durations — upstream-owned',
>>>>>>> 74015c0ddb0c71d23efc8a225f9fdc3412c80bf5
  '--number-virtualizer-spacer-end-count':
    'per-instance geometry knob set by the virtualizer view model',
  '--number-virtualizer-spacer-start-count':
    'per-instance geometry knob set by the virtualizer view model',
  '--number-virtualizer-viewport-rows':
    'per-instance geometry knob set by the virtualizer view model',
  '--palette-system-blue': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-system-green': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-system-indigo': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-system-orange': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-system-pink': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-system-purple': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-system-red': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-system-teal': 'the system palette — platform-owned upstream, carries its own modes',
  '--palette-transparent': 'a literal, not a theme decision',
  '--palette-white': 'a literal, not a theme decision',
  '--shadow-float': 'elevation is a neutral alpha ramp, not a palette',
  '--shadow-focus': 'elevation is a neutral alpha ramp, not a palette',
  '--shadow-focus-ring': 'elevation is a neutral alpha ramp, not a palette',
  '--shadow-none': 'elevation is a neutral alpha ramp, not a palette',
  '--shadow-raised': 'elevation is a neutral alpha ramp, not a palette',
  '--size-1px': 'layout measure — an app decision, not a palette one',
  '--size-auto': 'layout measure — an app decision, not a palette one',
  '--size-border': 'layout measure — an app decision, not a palette one',
  '--size-border-none': 'layout measure — an app decision, not a palette one',
  '--size-border-thick': 'layout measure — an app decision, not a palette one',
  '--size-content-max': 'layout measure — an app decision, not a palette one',
  '--size-drawer-max': 'layout measure — an app decision, not a palette one',
  '--size-full': 'layout measure — an app decision, not a palette one',
  '--size-hairline': 'layout measure — an app decision, not a palette one',
  '--size-max-content': 'layout measure — an app decision, not a palette one',
  '--size-menu-min': 'layout measure — an app decision, not a palette one',
  '--size-palette-max': 'layout measure — an app decision, not a palette one',
  '--size-radius-none': 'a zero literal, not a theme decision',
  '--size-sheet-max': 'layout measure — an app decision, not a palette one',
  '--size-switch-block': 'layout measure — an app decision, not a palette one',
  '--size-switch-inline': 'layout measure — an app decision, not a palette one',
  '--spacing-0': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-1': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-12': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-2': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-20': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-3': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-4': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-5': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-6': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-7': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-8': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-margin-auto': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-safe-bottom': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-safe-right': 'space ladder — a grid is not identity; override it in app CSS',
  '--spacing-safe-top': 'space ladder — a grid is not identity; override it in app CSS',
<<<<<<< HEAD
=======
  '--color-bkg-hero':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--font-hero-title-family':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--font-hero-title-leading':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--font-hero-title-size':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--font-hero-title-tracking':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--layer-toast':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--position-app-bar':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--position-app-bar-menu':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--position-combobox-listbox':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--position-multiselect-listbox':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--position-select-listbox':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--position-toast':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--position-tooltip-note':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--size-app-shell-footer-inline':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--size-app-shell-footer-inline-start':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--size-border-code-block':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--size-border-hero':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--size-radius-code-block':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--size-toast-inline':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--spacing-hero-caption-gap':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--spacing-hero-padding-block':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--spacing-hero-padding-inline':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--color-bkg-list-group':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--font-list-group-item-family':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--font-list-group-item-leading':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--font-list-group-item-size':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--spacing-list-group-item-padding-block':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--spacing-list-group-item-padding-inline':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
  '--spacing-hero-title-margin':
    'component override hook — unset by default, the sheet falls back to its own value; a host page sets it, a theme does not',
>>>>>>> 74015c0ddb0c71d23efc8a225f9fdc3412c80bf5
});

/**
 * Compares the bridge against the CSS a version of `@basenative/components`
 * actually ships.
 *
 * @param {string} componentsCss  the concatenated stylesheets to check
 * @param {object} [options]
 * @param {Iterable<string>} [options.exclude]  consumed names to ignore (e.g. component-local custom properties)
 * @returns {{ ok: boolean, unbridged: string[] }}
 */
export function validateBridge(componentsCss, { exclude = [] } = {}) {
  const consumed = new Set([...componentsCss.matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map((m) => m[1]));
  const bridged = new Set(CTI_BRIDGED);
  const excluded = new Set(exclude);
  const unbridged = [...consumed]
    .filter(
      (name) =>
        !bridged.has(name) &&
        !Object.prototype.hasOwnProperty.call(UPSTREAM_OWNED, name) &&
        !excluded.has(name),
    )
    .sort();
  return { ok: unbridged.length === 0, unbridged };
}

/**
 * The bridge as a string, for a consumer that adopts one constructed stylesheet
 * rather than linking `@basenative/theme/bridge.css`.
 *
 * @returns {string}
 */
export function bridgeToCti() {
  return BRIDGE_CSS;
}
