/**
 * Canonical unprefixed BaseNative platform token and component stylesheets.
 *
 * Derived from `docs/design-system/` and `apps/greenput/brand/brand.greenput.css`
 * (ADR 0011 §2.2). Declares zero retired `--bn-*` tokens and zero raw colour
 * literals; semantic colours resolve through `--gp-*` palette tokens in
 * `tokens.ts`.
 */
export const PLATFORM_TOKENS_CSS = `:root {
  --color-background: var(--gp-ink-50);
  --color-background-primary: var(--gp-paper);
  --color-background-secondary: var(--gp-ink-50);
  --color-background-tertiary: var(--gp-paper);
  --color-background-grouped-primary: var(--gp-ink-50);
  --color-background-grouped-2: var(--gp-paper);
  --color-bg: var(--color-background-primary);
  --color-fill-tertiary: var(--gp-ink-100);
  --color-fill-vibrant-tertiary: var(--gp-ink-100);
  --color-label-primary: var(--gp-ink-900);
  --color-text-label: var(--gp-ink-900);
  --color-text-label-2: var(--gp-ink-600);
  --color-text-label-3: var(--gp-ink-500);
  --color-gray-white: var(--gp-paper);
  --color-gray-3: var(--gp-ink-300);
  --color-separator-opaque: var(--gp-ink-200);
  --color-border-separator: var(--gp-ink-150);
  --color-border-separator-opaque: var(--gp-ink-300);
  --color-text-on-tint: var(--gp-paper);
  --color-focus-ring: var(--gp-green-600);
  --color-accent: var(--gp-green-400);
  --color-accent-blue: var(--gp-green-600);
  --color-accent-green: var(--gp-green-600);
  --color-tab-bar-selection: var(--gp-green-600);
  --color-segmented-control-selected-fill: var(--gp-paper);
  --color-overlay-default: color-mix(in srgb, var(--gp-ink-900) 32%, transparent);
  --color-success-strong: var(--gp-green-600);
  --color-warning-strong: var(--gp-copper-600);
  --color-danger-strong: var(--gp-brick-600);
  --color-info-strong: var(--gp-slate-600);
  --font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Liberation Sans", system-ui, sans-serif;
  --font-caption-1-size: 0.75rem;
  --font-footnote-size: 0.8125rem;
  --font-subheadline-size: 0.9375rem;
  --font-body-size: 1rem;
  --font-title-3-size: 1.25rem;
  --font-title-2-size: 1.375rem;
  --font-title-1-size: 1.75rem;
  --font-large-title-size: 2.125rem;
  --weight-regular: 400;
  --weight-medium: 500;
  --weight-semibold: 600;
  --weight-bold: 700;
  --weight-heavy: 800;
  --spacing-margin: 1rem;
  --size-target-min: 2.75rem;
  --glass-frost-regular: 20px;
}

@media screen and (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --color-background: var(--gp-ink-900);
    --color-background-primary: var(--gp-ink-900);
    --color-background-secondary: var(--gp-ink-800);
    --color-background-tertiary: var(--gp-ink-700);
    --color-background-grouped-primary: var(--gp-ink-900);
    --color-background-grouped-2: var(--gp-ink-800);
    --color-bg: var(--color-background-secondary);
    --color-fill-tertiary: var(--gp-ink-700);
    --color-fill-vibrant-tertiary: var(--gp-ink-700);
    --color-label-primary: var(--gp-ink-25);
    --color-text-label: var(--gp-ink-25);
    --color-text-label-2: var(--gp-ink-200);
    --color-text-label-3: var(--gp-ink-300);
    --color-separator-opaque: var(--gp-ink-600);
    --color-border-separator-opaque: var(--gp-ink-400);
    --color-segmented-control-selected-fill: var(--gp-ink-600);
    --color-text-on-tint: var(--gp-ink-900);
    --color-focus-ring: var(--gp-green-300);
    --color-accent-blue: var(--gp-green-300);
    --color-tab-bar-selection: var(--gp-green-300);
  }
}

@media screen {
  [data-theme="dark"] {
    --color-background: var(--gp-ink-900);
    --color-background-primary: var(--gp-ink-900);
    --color-background-secondary: var(--gp-ink-800);
    --color-background-tertiary: var(--gp-ink-700);
    --color-background-grouped-primary: var(--gp-ink-900);
    --color-background-grouped-2: var(--gp-ink-800);
    --color-bg: var(--color-background-secondary);
    --color-fill-tertiary: var(--gp-ink-700);
    --color-fill-vibrant-tertiary: var(--gp-ink-700);
    --color-label-primary: var(--gp-ink-25);
    --color-text-label: var(--gp-ink-25);
    --color-text-label-2: var(--gp-ink-200);
    --color-text-label-3: var(--gp-ink-300);
    --color-separator-opaque: var(--gp-ink-600);
    --color-border-separator-opaque: var(--gp-ink-400);
    --color-segmented-control-selected-fill: var(--gp-ink-600);
    --color-text-on-tint: var(--gp-ink-900);
    --color-focus-ring: var(--gp-green-300);
    --color-accent-blue: var(--gp-green-300);
    --color-tab-bar-selection: var(--gp-green-300);
  }
}
`;

export const PLATFORM_COMPONENTS_CSS = `[data-bn="bn-button"] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--gp-space-2);
  min-block-size: var(--size-target-min);
  padding-inline: var(--gp-space-4);
  border-radius: var(--gp-radius-full);
  border: 1.5px solid transparent;
  font-family: var(--font-family);
  font-weight: var(--weight-semibold);
  text-decoration: none;
  cursor: pointer;
}
[data-bn="bn-button"][data-variant="prominent"],
[data-bn="bn-button"][data-variant="glass-prominent"] {
  background: var(--gp-button-fill);
  color: var(--gp-button-fg);
}
[data-bn="bn-button"][data-variant="bordered"] {
  background: var(--color-background-grouped-2);
  color: var(--gp-primary-text, var(--color-text-label));
  border-color: var(--color-border-separator-opaque);
}
[data-bn="bn-button"][data-variant="borderless"],
[data-bn="bn-button"][data-variant="glass"] {
  background: transparent;
  color: var(--gp-primary-text, var(--color-text-label));
}
[data-bn="bn-button"][data-destructive="true"] {
  color: var(--color-danger-strong);
}
[data-bn="bn-button"][data-size="small"] {
  min-block-size: var(--gp-toolbar-control);
  padding-inline: var(--gp-space-3);
  font-size: var(--font-subheadline-size);
}
[data-bn="bn-button"][data-size="medium"] {
  min-block-size: var(--gp-control-h-sm);
  padding-inline: var(--gp-space-4);
}
[data-bn="bn-button"][data-size="large"] {
  min-block-size: var(--size-target-min);
  padding-inline: var(--gp-space-5);
}
[data-bn="bn-button"]:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
`;
