// The marketing document already owns the grids, screenshot crops, menu and
// phone tabs. Bind its unlayered, scoped roles to the same material as the
// public builder without changing that structure or the native popover.
export const MARKETING_HOME_CSS = `
:root[data-gp4="1"]{
  --font-family-body:var(--font-family-text);
  --font-size-body:var(--font-callout-size);--font-size-lead:1.125rem;--font-size-caption:.875rem;
  --font-size-title:clamp(var(--font-title-1-size),1.25rem + 1.5vw,2.25rem);
  --font-size-heading:var(--font-title-3-size);
  --color-bkg-page:var(--glass-canvas);--color-bkg-subtle:var(--glass-low);
  --color-bkg-raised:var(--glass-surface);--color-bkg-chip:var(--color-tint-fill);
  --color-text-primary:var(--glass-ink);--color-text-secondary:var(--glass-muted);
  --color-text-tertiary:var(--glass-muted);--color-text-action:var(--color-tint-strong);
  --color-text-action-hover:var(--glass-primary);--color-text-accent:var(--color-tint-strong);
  --color-icon-accent:var(--color-tint-strong);--color-focus-ring:var(--color-tint-strong);
  --color-border-default:var(--glass-rim);--color-border-strong:var(--glass-rule);
  --color-border-action:var(--color-tint);--color-border-hover:var(--glass-outline);
  --color-bkg-action-primary:var(--color-tint);--color-bkg-action-secondary:var(--glass-surface);
  --color-bkg-action-secondary-hover:var(--glass-fill);
  --size-radius-card:var(--size-radius-container);--size-radius-control:var(--size-radius-pill);
  --shadow-elevation-1:var(--glass-shadow);--shadow-elevation-2:var(--glass-shadow);
  --shadow-elevation-3:var(--glass-lift);
  --space-inset-page:max(var(--spacing-margin),(100% - var(--size-measure-page)) / 2);
  --space-section-block:clamp(var(--spacing-8),7vw,6rem);--space-inset-control-inline:1.125rem;
}

/* Keep the two green bands inverted even when the surrounding page is light.
   Their links and focus outlines need light ink independently of the CTA. */
main > section:is(:first-child,:last-child){
  --color-bkg-inverse:color-mix(in oklab,var(--color-tint) 46%,black);
  --color-bkg-action-ghost:transparent;
  --color-bkg-action-ghost-hover:color-mix(in oklab,var(--color-text-inverse) 12%,transparent);
  --color-border-inverse-strong:color-mix(in oklab,var(--color-text-inverse) 60%,transparent);
  --color-focus-ring:var(--color-text-inverse);
}
:root main > section:first-child > header > :is(menu,menu + p){
  margin-inline:0;justify-self:start;justify-content:flex-start;inline-size:100%;
}
@media(max-width:23rem){
  main > section:first-child > header > menu > li{flex:1 1 100%}
  main > section:first-child > header > menu > li > a{inline-size:100%}
}
body a:is([variant="accent"],[variant="primary"]){
  background:var(--color-tint);color:var(--color-text-on-tint);
  border-color:var(--color-tint-ring);box-shadow:var(--glass-shadow);
}
main > section:is(:first-child,:last-child) a[variant="accent"]{
  box-shadow:0 0 0 1px var(--color-border-inverse-strong),var(--glass-shadow);
}
body a:is([variant="accent"],[variant="primary"]):is(:hover,:active){
  background:color-mix(in oklab,var(--color-tint) 94%,var(--color-text-on-tint));
  color:var(--color-text-on-tint);text-decoration:underline;
}

:root body > :is(header,nav[data-tabbar],footer){
  background:var(--glass-pane);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);
  border-color:var(--glass-rim);
}
:root body > header{
  --color-text-inverse:var(--glass-ink);--color-text-inverse-secondary:var(--color-tint-strong);
  --color-icon-inverse:var(--color-tint-strong);--leaf-vein:var(--glass-surface);
  --color-bkg-inverse-raised:var(--glass-surface);--color-border-inverse-strong:var(--glass-rim);
  --color-bkg-action-ghost:var(--glass-fill);--color-bkg-action-ghost-hover:var(--glass-low);
  --color-focus-ring-inverse:var(--color-focus-ring);
  padding-block:.625rem;
}
:root body > header > a:first-child,:root body > footer > section > a:first-child{
  font:400 1.125rem/1.2 var(--glass-display);letter-spacing:var(--font-wordmark-tracking);
}
main article[variant="plain"]{background:var(--glass-pane);box-shadow:var(--glass-shadow)}
main article > b[aria-hidden]{font-family:var(--glass-mono)}
@media(max-width:999px){
  body > header nav > ul[popover]{
    min-inline-size:min(30ch,100% - 2rem);max-inline-size:calc(100% - 2rem);
    max-block-size:calc(100vh - 5rem);max-block-size:calc(100dvh - 5rem);overflow:auto;
  }
}
@media(max-width:760px){
  body > nav[data-tabbar]{padding:var(--spacing-2)}
  body > nav[data-tabbar] > ul{gap:var(--spacing-1)}
  :root body > footer > nav{grid-template-columns:var(--size-grid-cols-2);gap:var(--spacing-4)}
}
@media(forced-colors:active){
  body > nav[data-tabbar] a[aria-current]{outline:2px solid Highlight}
}
`;
