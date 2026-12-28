// Composed after the iOS foundation and before catalog-specific layouts.
// Keep role aliases on workspaces so the brand hero and acquisition pages
// retain their own colors and type choices.
export const WORKSPACE_GLASS = `@layer components{
  :root{
    --font-family-display:var(--glass-display);--font-family-text:var(--glass-sans);--font-family-mono:var(--glass-mono);
    --color-background:var(--glass-canvas);--color-background-grouped:var(--glass-canvas);
    --color-background-grouped-2:var(--glass-surface);--color-background-grouped-3:var(--glass-low);
    --color-text-label:var(--glass-ink);--color-text-label-2:var(--glass-muted);--color-text-label-3:var(--glass-muted);
    --color-tint-strong:var(--glass-primary);--color-tint:var(--glass-primary);--color-text-on-tint:var(--glass-canvas);
    --color-border-separator:var(--glass-rim);--color-border-separator-opaque:var(--glass-outline);
    --color-focus-ring:var(--glass-ink);--color-tint-fill:var(--glass-fill);
    --accent-fill:var(--glass-primary);--accent:var(--glass-primary);--color-text-link:var(--glass-ink);
  }
  body{font:400 .9375rem/1.53 var(--glass-sans);background:var(--glass-canvas);color:var(--glass-ink)}
  .workspace h1{font:400 2.25rem/1.17 var(--glass-display);letter-spacing:-.014em}
  .workspace .workspace-kicker{font:500 .8125rem/1.53 var(--glass-mono);color:var(--glass-muted);margin-block-end:.5rem}
  .workspace-section{border-radius:1.5rem;padding:1.5rem;gap:1rem}
  .workspace-section h2{font:600 1.25rem/1.4 var(--glass-sans);letter-spacing:-.0075em}
  .workspace-section :is(input:not([type=checkbox],[type=radio]),textarea,select){
    border-color:var(--glass-outline);border-radius:.75rem;min-height:44px;font-family:var(--glass-sans)
  }
  .workspace-section .lf-row label{font:600 .8125rem/1.45 var(--glass-sans);margin:0 0 .375rem}
  .workspace .field-hint{font:400 .8125rem/1.46 var(--glass-sans);color:var(--glass-muted)}
  .workspace .btn:not([data-destructive],[data-variant=danger]){font:550 .875rem/1.43 var(--glass-sans);border-radius:9999px;gap:.5rem;min-block-size:44px}
  .workspace-section .btn.ghost{color:var(--glass-ink);background:var(--glass-low);border-color:var(--glass-rim);border-radius:9999px}
  .workspace .btn.glass,.nav-chrome:not([data-variant=workspace]) .nav-links{
    padding:.25rem;background:var(--glass-pane);box-shadow:var(--glass-shadow);border:1px solid var(--glass-rim);
    backdrop-filter:var(--glass-blur);-webkit-backdrop-filter:var(--glass-blur);border-radius:9999px;color:var(--glass-ink)
  }
  .workspace .btn.glass{padding:.5rem 1rem}
  .nav-chrome,.nav-chrome:is([data-variant="workspace"],:not([data-variant])){background:var(--glass-canvas);box-shadow:none;border:0;backdrop-filter:none}
  .nav-chrome .nav{max-width:85rem;padding-block:.75rem}
  [data-bn-docs] .nav-chrome .mk-t{fill:var(--glass-primary);rx:5px}
  [data-bn-docs] .nav-chrome .mk-g{color:var(--glass-surface)}
  [data-bn-docs] .nav-chrome .mark{width:32px;height:32px}
  [data-bn-docs] .nav-chrome .nav{padding-inline:max(1.5rem,env(safe-area-inset-left)) max(1.5rem,env(safe-area-inset-right))}
  .nav-chrome .brand{font:600 1rem/1.5 var(--glass-sans);letter-spacing:0}
  .nav-chrome:not([data-variant=workspace]) .nav-links{gap:0;justify-content:center}
  .nav-chrome:not([data-variant=workspace]) .navlink,
  .nav-chrome[data-variant=workspace] .nav-links>.navlink{
    min-height:44px;font:500 .875rem/1.4 var(--glass-sans);padding-inline:.875rem;
    border-radius:9999px;border:0;color:var(--glass-muted)
  }
  .nav-chrome[data-variant=workspace] .nav-links{gap:.25rem;padding-block:.375rem}
  .nav-chrome .nav-links .navlink[aria-current=page]{background:var(--glass-fill);color:var(--glass-primary)}
  @media(min-width:65rem){
    .nav-chrome:not([data-variant=workspace]) .nav{display:grid;grid-template-columns:1fr auto 1fr;gap:1rem}
    .nav-chrome:not([data-variant=workspace]) .nav>.brand{justify-self:start}
  }
  @media(max-width:48rem){
    [data-bn-docs] .nav-chrome .nav{padding-inline:1.25rem}
    [data-bn-docs] .nav-chrome:not([data-variant=workspace]) .navlink{padding-inline:clamp(.25rem,1.9vw,.875rem);font-size:.8125rem}
    .workspace h1{font-size:1.75rem}
    .workspace-section{padding:1rem;border-radius:1rem}
    .nav-chrome:not([data-variant=workspace]) .nav-links{flex-basis:100%;border-radius:1.5rem}
    .nav-chrome:not([data-variant=workspace]) .navlink,.nav-chrome[data-variant=workspace] .nav-links>.navlink{padding-inline:.625rem}
  }
}`;
