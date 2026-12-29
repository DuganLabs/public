/**
 * The platform's token layer: GreenPut's shared visual language
 * (`@greenput/shared/design`) plus the density knobs a field app needs and
 * canonical unprefixed BaseNative tokens mapped onto the `--gp-*` palette.
 *
 * The platform is used one-handed, in a van, in daylight, often with gloves.
 * That drives three decisions that differ from the micro-sites:
 *
 *   1. Density. Rows are 3rem, cards are 12-16px padded, and structure is
 *      carried by rules rather than by gaps between floating cards — so a
 *      screen holds a day's work instead of four numbers.
 *   2. Tap size. Every interactive element answers at 44px even where it
 *      draws smaller, via the `[data-bn-tap]` hit expander below.
 *   3. A dark shell. The header is the brand ink, which anchors the page,
 *      cuts the glare of a full-width white bar in sun, and makes the app
 *      unmistakably GreenPut at arm's length.
 */

import {
  BN_ENTRY_CSS,
  GP_BASE_CSS,
  GP_PLATFORM_CSS,
  GP_TOKENS_CSS,
  minifyCss,
} from '@greenput/shared/design';

import tenantBrand from '../brand/brand.greenput.css?raw';

// Keep the tenant identity after the framework defaults in the same sheet.
// Adopted styles take precedence over a separate document stylesheet.
export const TOKEN_CSS = `${GP_PLATFORM_CSS}
${GP_TOKENS_CSS}
${tenantBrand}
${BN_ENTRY_CSS}

/* ── Platform density ──────────────────────────────────────────────────── */
:root {
  --gp-shell-h: var(--gp-toolbar-h);
  --gp-shell-top: calc(var(--gp-shell-h) + env(safe-area-inset-top, 0px));
  --gp-gutter: var(--gp-space-4);
  --gp-pane-max: 92rem;
  --gp-stack: var(--gp-space-5);
}
@media (min-width: 48rem) {
  :root {
    --gp-gutter: var(--gp-space-6);
    --gp-stack: var(--gp-space-6);
  }
}

${GP_BASE_CSS}

html, body { min-height: 100dvh; }
body { line-height: var(--gp-leading-snug); }
a { color: var(--gp-primary-text); text-underline-offset: 0.15em; }

/* A gloved thumb gets 44px even where the control draws smaller. The
   expander is transparent, centred on the control, and never affects
   layout — so a table row can stay 3rem tall with 2.125rem buttons in it
   and still pass 2.5.8 Target Size. */
[data-bn-tap] { position: relative; }
[data-bn-tap]::after {
  content: '';
  position: absolute;
  inset: 50% 0 0 50%;
  translate: -50% -50%;
  min-width: var(--gp-tap-min);
  min-height: var(--gp-tap-min);
  width: 100%;
  height: 100%;
}

[data-bn-skip-link] {
  position: absolute;
  inset-inline-start: var(--gp-space-3);
  inset-block-start: var(--gp-space-3);
  /* The skip link is a control like any other and gets the 44px floor. */
  display: inline-flex;
  align-items: center;
  min-block-size: var(--gp-tap-min);
  padding: var(--gp-space-2) var(--gp-space-4);
  background: var(--gp-surface);
  color: var(--gp-text-strong);
  font-weight: var(--gp-weight-semibold);
  border-radius: var(--gp-radius-md);
  box-shadow: var(--gp-shadow-md);
  transform: translateY(-250%);
  z-index: var(--gp-z-overlay);
  transition: transform var(--gp-motion-2);
}
[data-bn-skip-link]:focus-visible { transform: translateY(0); }

[data-bn-sr-only] {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

/* ── Canonical BaseNative token bridge ─────────────────────────────────────
   Maps unprefixed BaseNative semantic tokens (ADR 0011 §2.2) onto the
   \`--gp-*\` palette above. Zero retired \`--bn-*\` declarations are emitted. */
:root {
  /* Surfaces */
  --color-surface: var(--gp-surface);
  --color-surface-subtle: var(--gp-bg);
  --color-surface-muted: var(--gp-surface-sunk);
  --color-surface-raised: var(--gp-surface);
  --color-surface-inset: var(--gp-surface-sunk);
  --color-surface-inverse: var(--gp-surface-ink);

  /* Text */
  --color-text: var(--gp-text);
  --color-text-muted: var(--gp-text-muted);
  --color-text-subtle: var(--gp-text-subtle);
  --color-text-inverse: var(--gp-text-on-ink);
  --color-text-link: var(--gp-primary-text);

  /* Borders + focus */
  --color-border: var(--gp-rule);
  --color-border-strong: var(--gp-rule-strong);
  --color-border-control: var(--gp-border-control);
  --color-border-light: var(--gp-ink-100);
  /* Rows are separated by a rule, not by stripes — zebra banding fights the
     status rule on the start edge and makes a dense table noisier, not
     clearer. */
  --color-zebra: transparent;
  --color-border-focus: var(--gp-focus);
  --focus-ring-color: var(--gp-focus);
  --focus-ring: 0 0 0 2px var(--gp-surface), 0 0 0 4px var(--gp-focus);

  /* Brand scale */
  --color-primary-50: var(--gp-green-50);
  --color-primary-100: var(--gp-green-100);
  --color-primary-200: var(--gp-green-200);
  --color-primary-300: var(--gp-green-300);
  --color-primary-400: var(--gp-green-400);
  --color-primary-500: var(--gp-green-500);
  --color-primary-600: var(--gp-green-600);
  --color-primary-700: var(--gp-green-700);
  --color-primary-800: var(--gp-green-800);
  --color-primary-900: var(--gp-green-900);

  /* Semantic status */
  --color-success-500: var(--gp-green-500);
  --color-success-600: var(--gp-success);
  --color-warning-500: var(--gp-copper-500);
  --color-warning-600: var(--gp-warning);
  --color-error-500: var(--gp-brick-500);
  --color-error-600: var(--gp-danger);
  --color-error-fg: var(--gp-dead-ink);
  --color-info-500: var(--gp-slate-500);
  --color-info-600: var(--gp-info);
  --color-success-50: var(--gp-good-bg);
  --color-warning-50: var(--gp-move-bg);

  /* Alert surfaces */
  --color-info-bg: var(--gp-idle-bg);
  --color-info-border: var(--gp-slate-100);
  --color-info-text: var(--gp-idle-ink);
  --color-success-bg: var(--gp-good-bg);
  --color-success-border: var(--gp-green-100);
  --color-success-text: var(--gp-good-ink);
  --color-warning-bg: var(--gp-move-bg);
  --color-warning-border: var(--gp-copper-100);
  --color-warning-text: var(--gp-move-ink);
  --color-error-bg: var(--gp-dead-bg);
  --color-error-border: var(--gp-brick-100);
  --color-error-text: var(--gp-dead-ink);

  /* Badge surfaces — the signal families, whose inks are contrast-tested
     against their own tints in libs/shared/design/src/tokens.spec.ts. */
  --color-success-badge-bg: var(--gp-good-bg);
  --color-success-badge-text: var(--gp-good-ink);
  --color-warning-badge-bg: var(--gp-move-bg);
  --color-warning-badge-text: var(--gp-move-ink);
  --color-error-badge-bg: var(--gp-dead-bg);
  --color-error-badge-text: var(--gp-dead-ink);

  /* Selection */
  --color-selected-bg: var(--gp-primary-tint);
  --color-selected-text: var(--gp-good-ink);

  /* The platform already supplies --font-family, which --gp-font-sans uses. */
  --font-size-xs: var(--gp-text-xs);
  --font-size-sm: var(--gp-text-sm);
  --font-size-base: var(--gp-text-base);
  --font-size-lg: var(--gp-text-lg);
  --font-size-xl: var(--gp-text-xl);
  --font-size-2xl: var(--gp-text-2xl);
  --font-size-3xl: var(--gp-text-3xl);

  /* Spacing */
  --spacing-1: var(--gp-space-1);
  --spacing-2: var(--gp-space-2);
  --spacing-3: var(--gp-space-3);
  --spacing-4: var(--gp-space-4);
  --spacing-6: var(--gp-space-6);
  --spacing-8: var(--gp-space-7);
  --spacing-12: var(--gp-space-9);
  --spacing-16: var(--gp-space-10);

  /* Radius ladder */
  --radius-sm: var(--gp-radius-sm);
  --radius-md: var(--gp-radius-md);
  --radius-lg: var(--gp-radius-lg);
  --radius-xl: var(--gp-radius-xl);
  --radius-full: var(--gp-radius-full);
  --radius-control: var(--gp-radius-md);
  --radius-container: var(--gp-radius-lg);
  --radius-modal: var(--gp-radius-lg);

  /* Elevation */
  --shadow-sm: var(--gp-shadow-sm);
  --shadow-md: var(--gp-shadow-md);
  --shadow-lg: var(--gp-shadow-lg);
  --shadow-modal: var(--gp-shadow-lg);

  /* Controls — 44px, because gloves. */
  --size-control-height: var(--gp-control-h);
  --size-control-height-sm: var(--gp-control-h-sm);

  /* Motion */
  --transition-fast: var(--gp-motion-1);
  --transition-normal: var(--gp-motion-2);
  --transition-slow: var(--gp-motion-3);
  --motion-fast: var(--gp-motion-1);
  --motion-base: var(--gp-motion-2);
  --motion-slow: var(--gp-motion-3);

  /* Overlays */
  --scrim: var(--gp-scrim);
  --z-dropdown: var(--gp-z-overlay);
  --z-modal: var(--gp-z-overlay);
  --z-toast: var(--gp-z-toast);
}
`;

let adopted = false;

export function adoptDesignTokens(target: Document = document): void {
  if (adopted) return;
  const sheet = new CSSStyleSheet();
  // The rationale above is for whoever opens this file, not for the browser.
  sheet.replaceSync(minifyCss(TOKEN_CSS));
  target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet];
  adopted = true;
}

export function resetTokensForTesting(): void {
  adopted = false;
}
