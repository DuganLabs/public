import { NATIVE_CONTROL_CSS, DIRECT_SELECT_CSS } from './native-controls.js';
import { APPEARANCE_CSS } from './appearance.js';
import { DANGER_CSS } from './danger.js';

// Standalone pages can use the shared footer without the full site shell.
// A smaller root font must not shrink touch targets or compress the glyphs.
export const STANDALONE_APPEARANCE_CSS = APPEARANCE_CSS + NATIVE_CONTROL_CSS + DIRECT_SELECT_CSS + DANGER_CSS + `
@layer components {
  [data-bn="site-footer"]>.wrap{display:flex;flex-wrap:wrap;inline-size:100%;align-items:center;
    justify-content:space-between;gap:var(--spacing-3) var(--spacing-6)}
  [data-bn="site-footer"] fieldset[data-bn="appearance"]{inline-size:max-content;max-inline-size:100%}
  [data-bn="site-footer"] fieldset[data-bn="appearance"] span{
    min-block-size:max(44px,var(--size-target-min,2.75rem),var(--size-control-height,2.75rem))}
  [data-bn="site-footer"] fieldset[data-bn="appearance"] svg{flex:none}
}`;

// Compact footer for a standalone app with persistent navigation. The
// unlayered scheme follows the override even when the host sets its own
// unlayered light/dark default. Printing keeps the application's defaults.
export const APP_APPEARANCE_CSS = STANDALONE_APPEARANCE_CSS + `
@media screen {
  :root[data-theme="dark"]{color-scheme:dark}
  :root[data-theme="light"]{color-scheme:light}
}
@layer components {
  :root{--bn-app-footer-control-size:max(44px,var(--size-target-min,2.75rem),var(--size-control-height,2.75rem))}
  :is(footer[data-bn="site-footer"][data-bn-app-footer], [data-bn-shell-rail] > [data-bn-rail-foot]){
    box-sizing:border-box;align-items:center;
    padding:var(--spacing-4,1rem) var(--spacing-3,.75rem);
    border-block-start:var(--size-hairline,1px) solid var(--color-border-separator);
    background:var(--color-background-grouped-2);color:var(--color-text-label-2)}
  footer[data-bn="site-footer"][data-bn-app-footer]{
    display:flex;flex-wrap:wrap;justify-content:space-between;
    gap:var(--spacing-3,.75rem);position:static;min-inline-size:0;
    font:var(--font-subheadline,.9375rem/1.4 system-ui,sans-serif);
    --color-fill-3:var(--color-fill-tertiary,var(--color-tint-fill))}
  [data-bn-app-footer] [data-bn="appearance"]{scroll-margin-block:var(--spacing-4,1rem)}
  [data-bn-app-footer] [data-bn="appearance"] span{min-block-size:var(--bn-app-footer-control-size)}
}`;

// Standalone clients can opt in where their heading reset and dense table
// layout would otherwise override the component package's interaction styles.
export const STANDALONE_CONTROL_CSS = `
@layer components {
  dialog[data-bn="dialog"]{
    max-inline-size:min(var(--size-sheet-max,32rem),calc(100% - 2 * var(--spacing-4,1rem)));
    margin:auto;
  }
  dialog[data-bn="dialog"] [data-bn="dialog-title"]{
    color:var(--color-text-label);font-size:var(--font-title-2-size,1.375rem);
    line-height:var(--font-title-2-leading,1.25);text-transform:none;letter-spacing:normal;
    overflow-wrap:anywhere;
  }
  dialog[data-bn="dialog"] form[method="dialog"][data-bn="actions"]{
    margin:0;gap:var(--spacing-3,.75rem);flex-wrap:wrap;justify-content:flex-end;
  }
  [data-bn="table-container"] details > summary{
    cursor:pointer;min-block-size:max(44px,var(--size-target-min,2.75rem));
    padding-block:var(--spacing-3,.75rem);
  }
  [data-bn="table-container"] :is(summary,button[data-bn="button"]){
    scroll-margin-block:var(--spacing-3,.75rem);
  }
  [data-bn="table-container"] button[data-bn="button"][data-variant="default"]:focus-visible{
    outline-offset:-4px;
  }
}`;
